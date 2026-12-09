import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = fs.readFileSync(
  path.join(repoRoot, '.github/workflows/native-draft-release.yml'),
  'utf8',
);
const releaseGuide = fs.readFileSync(path.join(repoRoot, 'docs/RELEASING.md'), 'utf8');
const provenanceGuide = fs.readFileSync(
  path.join(repoRoot, 'docs/RELEASE-ATTESTATION-PROVENANCE.md'),
  'utf8',
);

const ATTEST_ACTION = 'actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6';

function jobSection(name, nextName) {
  const start = workflow.indexOf(`  ${name}:\n`);
  assert.ok(start >= 0, `workflow must define job ${name}`);
  const end = nextName
    ? workflow.indexOf(`  ${nextName}:\n`, start + 1)
    : workflow.length;
  assert.ok(end > start, `job ${name} must have a bounded workflow section`);
  return workflow.slice(start, end);
}

const PLATFORM_JOBS = [
  {
    name: 'release-mac',
    next: 'release-win',
    command: 'npm run release:mac',
    extension: '*.dmg',
    target: 'mac',
  },
  {
    name: 'release-win',
    next: 'release-linux',
    command: 'npm run release:win',
    extension: '*.exe',
    target: 'win',
  },
  {
    name: 'release-linux',
    next: null,
    command: 'npm run release:linux',
    extension: '*.AppImage',
    target: 'linux',
  },
];

test('native release workflow is manual-only and has a non-publishing bootstrap', () => {
  assert.match(workflow, /on:\n  workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^  (push|pull_request):/m);
  assert.match(workflow, /options:\n          - bootstrap\n          - mac\n          - win\n          - linux/);
  assert.match(workflow, /if: inputs\.target != 'bootstrap'/);

  const bootstrap = jobSection('bootstrap-tag-dispatch', 'release-mac');
  assert.match(bootstrap, /if: inputs\.target == 'bootstrap'/);
  assert.match(bootstrap, /permissions: \{\}/);
  assert.match(bootstrap, /GITHUB_REF.*refs\/heads\/main/);
  assert.match(bootstrap, /no release tag, native build, signing, upload, or publication/i);
  assert.doesNotMatch(bootstrap, /secrets\.|npm run release:|actions\/attest@/);
});

test('native release source is the exact protected tag and the workflow SHA', () => {
  const validate = jobSection('validate-release-ref', 'bootstrap-tag-dispatch');
  assert.match(validate, /GITHUB_REF_TYPE.*tag/);
  assert.match(validate, /GITHUB_REF.*expected_ref/);
  assert.match(validate, /GITHUB_REF_PROTECTED.*true/);
  assert.match(validate, /ref: refs\/tags\/\$\{\{ inputs\.release_tag \}\}/);
  assert.match(validate, /process\.env\.GITHUB_REF !== expectedRef/);
  assert.match(validate, /process\.env\.GITHUB_SHA !== sourceSha/);
  const expectedSemverGuard = String.raw`!(/^\d+\.\d+\.\d+`;
  assert.ok(validate.includes(expectedSemverGuard), 'the release tag validator must use a real digit SemVer pattern');
  assert.match(validate, /source_sha: \$\{\{ steps\.source\.outputs\.source_sha \}\}/);

  for (const item of PLATFORM_JOBS) {
    const section = jobSection(item.name, item.next);
    assert.match(section, /ref: \$\{\{ needs\.validate-release-ref\.outputs\.source_sha \}\}/);
  }

  assert.match(releaseGuide, /--ref main -f target=bootstrap/);
  assert.match(releaseGuide, /--ref "\$TAG" -f release_tag="\$TAG"/);
  assert.match(releaseGuide, /tag-protection ruleset/i);
});

test('each platform job scopes OIDC/attestation permissions and pins the reviewed action', () => {
  for (const item of PLATFORM_JOBS) {
    const section = jobSection(item.name, item.next);
    assert.match(section, /permissions:\n      contents: write\n      id-token: write\n      attestations: write/);
    // These are file subjects, not OCI images; no registry metadata record is created.
    assert.doesNotMatch(section, /artifact-metadata:\s*write/);
    assert.equal(section.split(ATTEST_ACTION).length - 1, 1, `${item.name} must pin one attestation step`);
    assert.ok(section.includes(`subject-path: apps/desktop/release/${item.extension}`));
  }
});

test('attestation bundles are exported to the draft Release and reconciled byte-for-byte', () => {
  for (const item of PLATFORM_JOBS) {
    const section = jobSection(item.name, item.next);
    const attestIndex = section.indexOf(ATTEST_ACTION);
    const uploadIndex = section.indexOf('Upload the Sigstore attestation bundle to the draft Release');
    const confirmIndex = section.indexOf('Confirm GitHub kept the Release as a draft');
    assert.match(section, /id: attestation/);
    assert.match(section, /steps\.attestation\.outputs\.bundle-path/);
    assert.match(section, /gh release upload/);
    assert.doesNotMatch(section, /gh release upload[^\n]*--clobber/);
    assert.match(section, /\.sigstore\.json/);
    assert.match(section, /ATTESTATION_BUNDLE_PATH/);
    assert.match(section, /ATTESTATION_ASSET_NAME/);
    assert.match(section, /bundleAsset/);
    assert.match(section, /bundleDigest/);
    assert.ok(attestIndex >= 0, `${item.name} must create an attestation`);
    assert.ok(uploadIndex > attestIndex, `${item.name} must export the generated bundle after attestation`);
    assert.ok(confirmIndex > uploadIndex, `${item.name} must reconcile the bundle after uploading it`);
    assert.ok(section.includes(`-${item.target}-attestation.sigstore.json`));
  }
});

test('attestation is generated after packaging and before the final draft-asset reconciliation', () => {
  for (const item of PLATFORM_JOBS) {
    const section = jobSection(item.name, item.next);
    const buildIndex = section.indexOf(item.command);
    const attestIndex = section.indexOf(ATTEST_ACTION);
    const confirmIndex = section.indexOf('Confirm GitHub kept the Release as a draft');
    assert.ok(buildIndex >= 0, `${item.name} must build and upload the final native artifact`);
    assert.ok(attestIndex > buildIndex, `${item.name} must attest after the final packaging/signing command`);
    assert.ok(confirmIndex > attestIndex, `${item.name} must reconcile uploaded bytes after attestation`);
  }
});

test('final local artifact bytes must match the uploaded GitHub Release asset', () => {
  for (const item of PLATFORM_JOBS) {
    const section = jobSection(item.name, item.next);
    assert.match(section, /const releaseDir = path\.resolve\('apps\/desktop\/release'\)/);
    assert.match(section, /const localNames = fs\.readdirSync\(releaseDir\)/);
    assert.match(section, /createHash\('sha256'\)\.update\(bytes\)\.digest\('hex'\)/);
    assert.match(section, /asset\.size !== bytes\.length/);
    assert.match(section, /asset\.digest !== localDigest/);
    assert.match(section, /release\.draft !== true/);
    assert.match(section, /still unpublished|still unpublished\./);
  }
});

test('provenance documentation keeps real-run verification as a separate release gate', () => {
  assert.match(provenanceGuide, /no real release run or artifact attestation has been produced or independently verified/i);
  assert.match(provenanceGuide, /GITHUB_SHA/);
  assert.match(provenanceGuide, /tag-protection/i);
  assert.match(provenanceGuide, /subject-path/);
  assert.match(provenanceGuide, /independently downloaded/i);
  assert.match(provenanceGuide, /not the separate detached binary-signature bundle/i);
  assert.match(releaseGuide, /docs\/LINUX-APPIMAGE-SIGNING\.md/);
});

test('workflow defaults to read-only and elevates permissions only inside native artifact jobs', () => {
  const globalPermissions = workflow.split('jobs:')[0];
  assert.match(globalPermissions, /^permissions:\n  contents: read$/m);
  assert.doesNotMatch(globalPermissions, /contents:\s*write|id-token:\s*write|attestations:\s*write/);

  const bootstrap = jobSection('bootstrap-tag-dispatch', 'release-mac');
  assert.match(bootstrap, /permissions: \{\}/);
  for (const item of PLATFORM_JOBS) {
    const section = jobSection(item.name, item.next);
    assert.match(section, /permissions:\n      contents: write\n      id-token: write\n      attestations: write/);
  }
});


test('native artifact jobs wait for the exact-tag eight-shard Linux acceptance suite', () => {
  const acceptance = jobSection('release-acceptance-tests', 'release-mac');
  assert.match(acceptance, /needs: validate-release-ref/);
  assert.match(acceptance, /timeout-minutes: 330/);
  assert.match(acceptance, /shard: \[1, 2, 3, 4, 5, 6, 7, 8\]/);
  assert.match(acceptance, /ref: \$\{\{ needs\.validate-release-ref\.outputs\.source_sha \}\}/);
  assert.match(acceptance, /npm run version:check/);
  assert.match(acceptance, /npm run build/);
  assert.match(acceptance, /npm run typecheck/);
  assert.match(acceptance, /install-linux-test-deps\.sh/);
  assert.match(acceptance, /generate-office-test-fixtures\.sh/);
  assert.match(acceptance, /--test-shard=\$\{\{ matrix\.shard \}\}\/8/);
  assert.match(acceptance, /test-file-progress-reporter\.mjs/);

  for (const item of PLATFORM_JOBS) {
    const section = jobSection(item.name, item.next);
    assert.match(section, /needs: \[validate-release-ref, release-acceptance-tests\]/);
    assert.doesNotMatch(section, /name: Full test suite/);
    assert.doesNotMatch(section, /npm test/);
    assert.match(section, /name: Platform tests/);
  }
});


test('release guide distinguishes shared full-suite acceptance from native platform checks', () => {
  assert.match(releaseGuide, /shared eight-shard Linux acceptance suite must pass on the validated source SHA/i);
  assert.match(releaseGuide, /Each dispatch first runs the shared `release-acceptance-tests` matrix on the validated immutable source SHA/i);
  assert.match(releaseGuide, /selected native job then checks out that same source SHA and runs version-check, build, typecheck and native platform tests/i);
  assert.doesNotMatch(releaseGuide, /Each job reruns version-check, build, typecheck, the full suite and platform tests on the tag's immutable commit SHA/i);
});

test('native release workflow pins every third-party action to an immutable full commit SHA', () => {
  const refs = [...workflow.matchAll(/^\s*uses:\s*([^\s#]+)/gm)].map((match) => match[1]);
  assert.ok(refs.length > 0, 'workflow must declare its third-party actions');
  for (const ref of refs) {
    assert.match(ref, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[a-f0-9]{40}$/, ref + ' must use a full commit SHA');
  }

  const expected = [
    ['actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1', 5],
    ['actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce', 4],
    ['actions/setup-python@6d4fd22b20465ccc0f7354476588e8df7c9ca0e0', 1],
    [ATTEST_ACTION, 3],
  ];
  for (const [ref, count] of expected) {
    assert.equal(refs.filter((candidate) => candidate === ref).length, count, ref + ' reference count changed');
  }
});
