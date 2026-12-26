import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const WORKFLOW = fs.readFileSync(path.join(ROOT, '.github/workflows/native-draft-release.yml'), 'utf8');
const CI = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
const PACKAGE = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const GUIDE = fs.readFileSync(path.join(ROOT, 'docs/RELEASING.md'), 'utf8');

test('native release workflow is manual-only and requires the exact protected main ref', () => {
  assert.match(WORKFLOW, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(WORKFLOW, /^  (?:push|pull_request|release):/m);
  assert.ok(WORKFLOW.includes('GITHUB_REF_TYPE') && WORKFLOW.includes('"branch"'));
  assert.ok(WORKFLOW.includes('GITHUB_REF') && WORKFLOW.includes('refs/heads/main'));
  assert.ok(WORKFLOW.includes('GITHUB_REF_PROTECTED') && WORKFLOW.includes('"true"'));
  assert.ok(WORKFLOW.includes('Checkout the immutable main commit that triggered this dispatch'));
  assert.ok(WORKFLOW.includes('ref: ${{ github.sha }}'));
  assert.ok(WORKFLOW.includes('refs/tags/${tag}'));
  assert.ok(!WORKFLOW.includes('GITHUB_REF_TYPE') || !WORKFLOW.includes('!= "tag"'));
  assert.ok(!WORKFLOW.includes('ref: refs/tags/${{ inputs.release_tag }}'));
  assert.ok(WORKFLOW.includes('cancel-in-progress: false'));
  const lines = WORKFLOW.split(/\r?\n/);
  const jobsIndex = lines.indexOf('jobs:');
  const topLevel = lines.slice(0, jobsIndex);
  const topPermissionIndex = topLevel.indexOf('permissions:');
  assert.notEqual(topPermissionIndex, -1, 'workflow defaults must be explicit');
  assert.equal(topLevel[topPermissionIndex + 1], '  contents: read');
  assert.ok(!topLevel.includes('  contents: write'), 'workflow default must not grant write');

  const validationStart = lines.indexOf('  validate-release-ref:');
  const macStart = lines.indexOf('  release-mac:');
  assert.ok(validationStart >= 0 && macStart > validationStart);
  assert.ok(!lines.slice(validationStart, macStart).includes('      contents: write'));

  for (const jobName of ['release-mac', 'release-win', 'release-linux']) {
    const jobStart = lines.indexOf(`  ${jobName}:`);
    assert.notEqual(jobStart, -1, `${jobName} must exist`);
    assert.equal(lines[jobStart + 1], '    permissions:', `${jobName} must own a job permission block`);
    assert.equal(lines[jobStart + 2], '      contents: write', `${jobName} must own the upload permission`);
  }
});

test('release input is bound to the root product version and immutable full source SHA', () => {
  const lines = WORKFLOW.split(/\r?\n/);
  assert.ok(WORKFLOW.includes("!/^\\d+\\.\\d+\\.\\d+"), 'version validation must use JavaScript digit/dot regex escapes, not literal backslashes');
  assert.ok(!WORKFLOW.includes("!/^\\\\d+\\\\.\\\\d+\\\\.\\\\d+"), 'version validation must not be double-escaped inside the quoted heredoc');

  assert.ok(WORKFLOW.includes('RELEASE_TAG: ${{ inputs.release_tag }}'));
  assert.ok(WORKFLOW.includes("['check-ref-format', tagRef]"));
  assert.ok(WORKFLOW.includes("['rev-parse', '--verify', `${tagRef}^{commit}`]"));
  assert.ok(WORKFLOW.includes('if (tagSha !== sourceSha)'));
  assert.ok(WORKFLOW.includes('process.env.GITHUB_SHA'));
  const versionGuard = lines.find((line) => line.includes('typeof version !=='));
  assert.ok(versionGuard?.includes('/^\\d+\\.\\d+\\.\\d+'), 'release version guard must match numeric semver components');
  assert.equal(versionGuard?.includes('/^\\\\d+'), false, 'the regex literal must not double-escape digit classes');
  assert.ok(WORKFLOW.includes("join('\\\\.')"));
  assert.ok(WORKFLOW.includes('package.json'));
  assert.ok(WORKFLOW.includes('source_sha='));
  assert.ok(WORKFLOW.includes('needs.validate-release-ref.outputs.source_sha'));
});

test('CI actions are pinned to immutable upstream commit SHAs', () => {
  for (const reference of [
    'uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803',
    'uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38',
    'uses: actions/setup-python@ece7cb06caefa5fff74198d8649806c4678c61a1',
  ]) {
    assert.ok(CI.includes(reference), `CI must pin ${reference.split('@')[0]}`);
  }
  for (const mutableRef of [
    'uses: actions/checkout@v4',
    'uses: actions/setup-node@v4',
    'uses: actions/setup-python@v5',
  ]) {
    assert.ok(!CI.includes(mutableRef), `CI must not use mutable action ref ${mutableRef}`);
  }
});

test('CI and all native targets use the exact supported Node/npm toolchain', () => {
  assert.equal(CI.split('node-version: "24.24.0"').length - 1, 2);
  assert.equal(CI.split('test "$(npm --version)" = "11.21.3"').length - 1, 2);
  assert.equal(WORKFLOW.split('node-version: "24.24.0"').length - 1, 3);
  assert.equal(WORKFLOW.split('test "$(npm --version)" = "11.21.3"').length - 1, 3);
  assert.equal(PACKAGE.packageManager, 'npm@11.21.3');
});

test('each native target runs build, typecheck, full tests and platform tests before packaging', () => {
  for (const command of ['npm ci', 'npm run version:check', 'npm run build', 'npm run typecheck', 'node --test tests/platform.test.mjs']) {
    assert.ok(WORKFLOW.includes(command), `workflow must include ${command}`);
  }
  assert.ok(WORKFLOW.includes('xvfb-run -a npm test'));
  assert.ok(WORKFLOW.includes('run: npm test'));
});

test('native release jobs use a protected environment and only their own signing secrets', () => {
  assert.equal(WORKFLOW.split('environment: release').length - 1, 3);
  for (const name of ['CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER', 'WIN_CSC_LINK', 'WIN_CSC_KEY_PASSWORD', 'GH_TOKEN']) {
    assert.ok(WORKFLOW.includes(name), `workflow must wire ${name}`);
  }
  assert.ok(WORKFLOW.includes('npm run release:mac'));
  assert.ok(WORKFLOW.includes('npm run release:win'));
  assert.ok(WORKFLOW.includes('npm run release:linux'));
});

test('post-upload checks require draft state, uploaded assets, positive size and SHA-256 metadata', () => {
  assert.equal(WORKFLOW.split("run: |\n          node --input-type=module <<'NODE'").length - 1, 3);
  assert.equal(WORKFLOW.split('release.draft !== true').length - 1, 3);
  assert.equal(WORKFLOW.split("asset.state !== 'uploaded'").length - 1, 3);
  assert.equal(WORKFLOW.split('/^sha256:[a-f0-9]{64}$/i').length - 1, 3);
});

test('Linux AppImage build receives pinned SLSA provenance before its asset can be signed', () => {
  const jobStart = WORKFLOW.indexOf('  release-linux:');
  assert.ok(jobStart >= 0, 'Linux release job must remain present');
  const job = WORKFLOW.slice(jobStart);
  assert.ok(job.includes('    permissions:\n      contents: write\n      id-token: write\n      attestations: write\n      artifact-metadata: write'));
  assert.ok(job.includes('appimages=(apps/desktop/release/*.AppImage)'));
  assert.ok(job.includes('Expected exactly one x64 AppImage in apps/desktop/release'));
  const select = job.indexOf('Select the single AppImage built for this release');
  const build = job.indexOf('run: npm run release:linux');
  const attest = job.indexOf('Attest AppImage build provenance');
  const confirm = job.indexOf('Confirm GitHub kept the Release as a draft and uploaded AppImage assets');
  assert.ok(select > build && attest > select && confirm > attest,
    'only the completed native build output is attested, before workflow confirmation');
  assert.ok(job.includes('uses: actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6 # v4.2.2'));
  assert.ok(job.includes('subject-path: ${{ steps.appimage.outputs.path }}'));
});
test('release guide documents protected-main dispatch, the pinned toolchain and manual draft targets', () => {
  assert.ok(GUIDE.includes('Native draft release workflow'));
  assert.ok(GUIDE.includes('Environment named `release`'));
  assert.ok(GUIDE.includes('at least one named human **required reviewer**'), 'release Environment must require a human reviewer');
  assert.ok(GUIDE.includes('Prevent self-review'), 'release Environment must prevent dispatcher self-approval');
  assert.ok(GUIDE.includes('Restrict deployment branches/tags to the protected `main` branch'));
  assert.ok(GUIDE.includes('Environment-scoped secrets'), 'release credentials must remain environment scoped');
  assert.ok(GUIDE.includes('one platform per run'));
  assert.ok(GUIDE.includes('GITHUB_REF_PROTECTED=true'));
  assert.ok(GUIDE.includes('packageManager: npm@11.21.3'));
  assert.ok(GUIDE.includes('gh workflow run native-draft-release.yml --ref main -f release_tag="$TAG"'));
  assert.ok(GUIDE.includes('never publishes the Release automatically'));
});


test('native release revalidates remote tag/source before packaging and after each target upload', () => {
  assert.equal(WORKFLOW.split('node scripts/verify-release-tag.mjs').length - 1, 3);
  assert.equal(WORKFLOW.split('SOURCE_SHA: ${{ needs.validate-release-ref.outputs.source_sha }}').length - 1, 6);
});
