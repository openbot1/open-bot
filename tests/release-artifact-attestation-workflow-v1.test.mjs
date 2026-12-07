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
  },
  {
    name: 'release-win',
    next: 'release-linux',
    command: 'npm run release:win',
    extension: '*.exe',
  },
  {
    name: 'release-linux',
    next: null,
    command: 'npm run release:linux',
    extension: '*.AppImage',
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
});
