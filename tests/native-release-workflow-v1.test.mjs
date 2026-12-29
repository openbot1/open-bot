import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const WORKFLOW = fs.readFileSync(path.join(ROOT, '.github/workflows/native-draft-release.yml'), 'utf8');
const GUIDE = fs.readFileSync(path.join(ROOT, 'docs/RELEASING.md'), 'utf8');

function jobSection(name, nextName) {
  const start = WORKFLOW.indexOf(`  ${name}:\n`);
  assert.ok(start >= 0, `workflow must define job ${name}`);
  const end = nextName ? WORKFLOW.indexOf(`  ${nextName}:\n`, start + 1) : WORKFLOW.length;
  assert.ok(end > start, `job ${name} must have a bounded section`);
  return WORKFLOW.slice(start, end);
}

const PLATFORM_JOBS = [
  { name: 'release-mac', next: 'release-win', command: 'npm run release:mac' },
  { name: 'release-win', next: 'release-linux', command: 'npm run release:win' },
  { name: 'release-linux', next: null, command: 'npm run release:linux' },
];

test('native release workflow is manual-only, read-only by default, and has a no-op bootstrap', () => {
  assert.match(WORKFLOW, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(WORKFLOW, /^  (?:push|pull_request|release):/m);
  const globalPermissions = WORKFLOW.split('jobs:')[0];
  assert.match(globalPermissions, /^permissions:\n  contents: read$/m);
  assert.doesNotMatch(globalPermissions, /contents:\s*write|id-token:\s*write|attestations:\s*write/);
  assert.match(WORKFLOW, /options:\n          - bootstrap\n          - mac\n          - win\n          - linux/);
  const bootstrap = jobSection('bootstrap-tag-dispatch', 'release-mac');
  assert.match(bootstrap, /if: inputs\.target == 'bootstrap'/);
  assert.match(bootstrap, /permissions: \{\}/);
  assert.match(bootstrap, /GITHUB_REF.*refs\/heads\/main/);
  assert.doesNotMatch(bootstrap, /secrets\.|npm run release:|actions\/attest@/);
  assert.ok(WORKFLOW.includes('cancel-in-progress: false'));
});

test('release source is bound to the exact protected version tag and immutable workflow SHA', () => {
  const validate = jobSection('validate-release-ref', 'bootstrap-tag-dispatch');
  assert.match(validate, /GITHUB_REF_TYPE.*tag/);
  assert.match(validate, /GITHUB_REF.*expected_ref/);
  assert.match(validate, /GITHUB_REF_PROTECTED.*true/);
  assert.ok(WORKFLOW.includes('refs/tags/${{ inputs.release_tag }}'));
  assert.ok(WORKFLOW.includes("['describe', '--tags', '--exact-match', 'HEAD']"));
  assert.ok(WORKFLOW.includes("execFileSync('git', ['describe', '--tags', '--exact-match', 'HEAD']"));
  assert.ok(WORKFLOW.includes('package.json'));
  assert.ok(WORKFLOW.includes('source_sha='));
  assert.match(validate, /process\.env\.GITHUB_SHA !== sourceSha/);
  for (const item of PLATFORM_JOBS) {
    assert.match(jobSection(item.name, item.next), /ref: \$\{\{ needs\.validate-release-ref\.outputs\.source_sha \}\}/);
  }
});

test('shared Linux full-suite acceptance uses eight shards before native platform jobs', () => {
  const acceptance = jobSection('release-acceptance-tests', 'release-mac');
  assert.match(acceptance, /needs: validate-release-ref/);
  assert.match(acceptance, /runs-on: ubuntu-latest/);
  assert.match(acceptance, /timeout-minutes: 330/);
  assert.match(acceptance, /shard: \[1, 2, 3, 4, 5, 6, 7, 8\]/);
  for (const command of ['npm ci', 'npm run version:check', 'npm run build', 'npm run typecheck',
    'install-linux-test-deps.sh', 'generate-office-test-fixtures.sh', '--test-shard=${{ matrix.shard }}/8']) {
    assert.ok(acceptance.includes(command), `shared acceptance job must include ${command}`);
  }
  assert.ok(acceptance.includes('xvfb-run -a npm test'));
  for (const item of PLATFORM_JOBS) {
    const section = jobSection(item.name, item.next);
    assert.match(section, /needs: \[validate-release-ref, release-acceptance-tests\]/);
    assert.ok(section.includes(item.command));
    assert.ok(section.includes('node --test tests/platform.test.mjs'));
    assert.doesNotMatch(section, /name: Full test suite|run: npm test|xvfb-run -a npm test/);
  }
});

test('native jobs use the protected release environment and target-specific signing secrets', () => {
  assert.equal(WORKFLOW.split('environment: release').length - 1, 3);
  for (const item of PLATFORM_JOBS) {
    const section = jobSection(item.name, item.next);
    assert.match(section, /permissions:\n      contents: write\n      id-token: write\n      attestations: write/);
    assert.ok(section.includes(item.command));
  }
  for (const name of ['CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_API_KEY', 'APPLE_API_KEY_ID',
    'APPLE_API_ISSUER', 'WIN_CSC_LINK', 'WIN_CSC_KEY_PASSWORD', 'GH_TOKEN']) {
    assert.ok(WORKFLOW.includes(name), `workflow must wire ${name}`);
  }
});

test('post-upload checks keep draft state and reconcile each local artifact and attestation bundle by bytes', () => {
  assert.equal(WORKFLOW.split("run: |\n          node --input-type=module <<'NODE'").length - 1, 3);
  assert.equal(WORKFLOW.split('release.draft !== true').length - 1, 3);
  for (const item of PLATFORM_JOBS) {
    const section = jobSection(item.name, item.next);
    assert.ok(section.includes('bundleAsset'));
    assert.ok(section.includes('bundleDigest'));
    assert.ok(section.includes('asset.digest !== localDigest'));
    assert.ok(section.includes('asset.size !== bytes.length'));
  }
  assert.equal(WORKFLOW.split('gh release upload').length - 1, 3);
  assert.doesNotMatch(WORKFLOW, /gh release upload[^\n]*--clobber/);
});

test('release guide documents bootstrap, exact protected tag dispatch, and draft-only publication boundary', () => {
  assert.ok(GUIDE.includes('Native draft release workflow'));
  assert.ok(GUIDE.includes('Environment named `release`'));
  assert.ok(GUIDE.includes('safe one-time bootstrap'));
  assert.ok(GUIDE.includes('--ref main -f target=bootstrap'));
  assert.ok(GUIDE.includes('tag-protection ruleset'));
  assert.ok(GUIDE.includes('same exact tag ref'));
  assert.ok(GUIDE.includes('never publishes the Release automatically'));
  assert.ok(GUIDE.includes('docs/LINUX-APPIMAGE-SIGNING.md'));
});
