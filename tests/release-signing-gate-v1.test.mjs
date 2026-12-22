/**
 * Regression guards for the native desktop release-signing gate.
 *
 * This locks the checked-in electron-builder settings, release preflight
 * credential/host requirements, and operator documentation together.
 * It does not perform signing or notarization.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const BUILDER = fs.readFileSync(path.join(ROOT, 'apps/desktop/electron-builder.yml'), 'utf8');
const PREFLIGHT = fs.readFileSync(path.join(ROOT, 'scripts/release-preflight.mjs'), 'utf8');
const GUIDE = fs.readFileSync(path.join(ROOT, 'docs/RELEASING.md'), 'utf8');
const APPIMAGE_SIGNING_WORKFLOW = fs.readFileSync(path.join(ROOT, '.github/workflows/sign-linux-appimage.yml'), 'utf8');
const RELEASE_WORKFLOW = fs.readFileSync(path.join(ROOT, '.github/workflows/native-draft-release.yml'), 'utf8');

function yamlSection(source, name, nextName) {
  const start = source.indexOf(`\n${name}:\n`);
  assert.ok(start >= 0, `electron-builder config must contain top-level ${name} section`);
  const end = source.indexOf(`\n${nextName}:\n`, start + 1);
  return source.slice(start, end < 0 ? source.length : end);
}

const mac = yamlSection(BUILDER, 'mac', 'win');
const win = yamlSection(BUILDER, 'win', 'protocols');
const linux = yamlSection(BUILDER, 'linux', '__end__');

test('macOS release requires native Developer ID signing and notarization', () => {
  assert.match(mac, /^  forceCodeSigning: true$/m);
  assert.match(mac, /^  hardenedRuntime: true$/m);
  assert.match(mac, /^  notarize: true$/m);
  assert.match(PREFLIGHT, /process\.platform !== 'darwin'/);
  for (const name of ['CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER']) {
    assert.ok(PREFLIGHT.includes(`'${name}'`), `preflight must require ${name}`);
    assert.ok(GUIDE.includes(name), `release guide must document ${name}`);
  }
});

test('Windows release requires native Authenticode signing', () => {
  assert.match(win, /^  forceCodeSigning: true$/m);
  assert.match(PREFLIGHT, /process\.platform !== 'win32'/);
  assert.ok(PREFLIGHT.includes('WIN_CSC_LINK') && PREFLIGHT.includes('CSC_LINK'));
  assert.ok(PREFLIGHT.includes('WIN_CSC_KEY_PASSWORD') && PREFLIGHT.includes('CSC_KEY_PASSWORD'));
  for (const name of ['WIN_CSC_LINK', 'WIN_CSC_KEY_PASSWORD', 'GH_TOKEN']) {
    assert.ok(GUIDE.includes(name), `release guide must document ${name}`);
  }
});

test('all release targets require the tagged clean-tree preflight and publishing token', () => {
  assert.match(PREFLIGHT, /git\(\['status', '--porcelain'\]\)/);
  assert.match(PREFLIGHT, /git\(\['describe', '--tags', '--exact-match', 'HEAD'\]\)/);
  assert.match(PREFLIGHT, /versionCheck\.status !== 0/);
  assert.match(PREFLIGHT, /if \(!process\.env\.GH_TOKEN\)/);
  assert.match(GUIDE, /clean Git working tree/);
  assert.match(GUIDE, /exact tag matching the root package version/);
});

test('Linux AppImage remains explicitly unsigned rather than being misrepresented', () => {
  assert.match(linux, /target:\s*\n\s+- target: AppImage/);
  assert.match(PREFLIGHT, /Linux AppImage is not code-signed/);
  assert.match(GUIDE, /not GPG-signed/i);
});

test('preflight reports gate outcomes without printing credential values', () => {
  assert.match(PREFLIGHT, /No signing or notarization was performed by this preflight/);
  assert.doesNotMatch(PREFLIGHT, /console\.(?:log|error)\(process\.env\./);
});

test('Linux AppImage signing requires the release tag to resolve to the exact protected main dispatch commit before signing', () => {
  const jobStart = APPIMAGE_SIGNING_WORKFLOW.indexOf('  sign-linux-appimage:');
  assert.ok(jobStart >= 0, 'AppImage signing job must remain present');
  const job = APPIMAGE_SIGNING_WORKFLOW.slice(jobStart);
  const tagGate = job.indexOf('Verify release tag resolves to the protected main dispatch commit');
  const assetDownload = job.indexOf('Validate the draft release and download the exact asset');
  const signing = job.indexOf('cosign sign-blob --yes');
  assert.ok(tagGate >= 0, 'signing job must explicitly validate the release tag target');
  assert.ok(tagGate < assetDownload, 'release tag target must be checked before artifact download');
  assert.ok(tagGate < signing, 'release tag target must be checked before requesting Sigstore signing identity');

  const preSignRecheck = job.indexOf('Re-verify release tag immediately before requesting a signing identity');
  assert.ok(preSignRecheck > assetDownload && preSignRecheck < signing, 'tag must be re-resolved after artifact download and immediately before Cosign');
  assert.ok(job.indexOf('Release tag moved away from the protected main dispatch commit before signing.') > preSignRecheck, 'pre-sign check must fail closed on tag movement');

  const tagGateBlock = job.slice(tagGate, assetDownload);
  const tagFormat = tagGateBlock.indexOf('Release tag is not a supported version/channel tag.');
  const tagLookup = tagGateBlock.indexOf('git/ref/tags/');
  assert.ok(tagFormat >= 0 && tagFormat < tagLookup, 'tag syntax must be validated before constructing the Git ref API path');
  const guardStart = tagGateBlock.indexOf('if [[ ! "$RELEASE_TAG" =~');
  const guardFail = tagGateBlock.indexOf('fail "Release tag is not a supported version/channel tag."');
  const guardEnd = tagGateBlock.indexOf('\n          fi', guardFail);
  assert.ok(guardStart >= 0 && guardFail > guardStart && guardEnd > guardFail, 'invalid tags must actually fail inside the early syntax guard');
  assert.ok(job.includes("^v[0-9]+[.][0-9]+[.][0-9]+(-(dogfood|nightly|lab)([.][0-9A-Za-z.-]+)?)?$"), 'Bash tag validation must use literal-dot character classes');
  assert.match(job, /git\/ref\/tags\/\$RELEASE_TAG/);
  assert.match(job, /git\/tags\/\$object_sha/);
  assert.match(job, /object_type.*==.*commit/);
  assert.match(job, /object_sha.*GITHUB_SHA/);
  assert.match(job, /for depth in 1 2 3 4 5/);

  const preSignDraftCheck = job.indexOf('The exact release must still be a draft before requesting a signing identity.');
  assert.ok(preSignDraftCheck > preSignRecheck && preSignDraftCheck < signing, 'release must remain draft after artifact verification and before Cosign');
  const preUploadRecheck = job.indexOf('Re-verify tag and draft target immediately before bundle upload');
  const upload = job.indexOf('gh release upload "$RELEASE_TAG"');
  const postUploadTagCheck = job.indexOf('Release tag no longer resolves to the protected main dispatch commit after bundle upload.');
  const postUploadDraftCheck = job.indexOf('.draft == true', upload);
  assert.ok(postUploadTagCheck > upload, 'tag-to-source binding must be checked after bundle upload');
  assert.ok(postUploadDraftCheck > upload, 'the post-upload GitHub API jq check must confirm the release is still draft');
  assert.ok(preUploadRecheck > signing && preUploadRecheck < upload, 'tag and draft target must be rechecked after signing and before bundle upload');
  assert.ok(job.indexOf('Release tag moved away from the protected main commit before bundle upload.') > preUploadRecheck, 'pre-upload tag movement must fail closed');
  assert.ok(job.indexOf('The exact release is no longer a draft before bundle upload.') > preUploadRecheck, 'a published release must reject signature upload');
});

test('Linux AppImage signing is skipped unless main has branch protection or a ruleset', () => {
  const jobStart = APPIMAGE_SIGNING_WORKFLOW.indexOf('  sign-linux-appimage:');
  assert.ok(jobStart >= 0, 'AppImage signing job must remain present');
  const job = APPIMAGE_SIGNING_WORKFLOW.slice(jobStart);
  assert.match(job, /^    if: github\.ref == 'refs\/heads\/main' && github\.ref_protected$/m);
  assert.ok(job.indexOf('    if:') < job.indexOf('    permissions:'), 'the protection guard must skip the job before write/OIDC permissions are granted');
  assert.match(job, /^      contents: write\n      id-token: write$/m);
});


test('release guide keeps public toolchain pins separate from environment secrets', () => {
  assert.match(GUIDE, /Node\.js `24\.24\.0` and npm `11\.21\.3`/);
  assert.match(GUIDE, /public toolchain-version pins verified by CI, \*\*not secrets\*\*/);
  assert.match(GUIDE, /store only the credentials below as GitHub Environment-scoped secrets/);
  assert.doesNotMatch(GUIDE, /Store these values as \*\*environment secrets\*\*/);
});

test('native draft-release grants write access only to the three release target jobs', () => {
  const topLevel = RELEASE_WORKFLOW.slice(0, RELEASE_WORKFLOW.indexOf('jobs:'));
  assert.match(topLevel, /^permissions:\s*\n\s+contents: read$/m);
  assert.doesNotMatch(topLevel, /contents: write/);

  const validation = RELEASE_WORKFLOW.slice(
    RELEASE_WORKFLOW.indexOf('  validate-release-ref:'),
    RELEASE_WORKFLOW.indexOf('  release-mac:'),
  );
  assert.doesNotMatch(validation, /permissions:\s*\n\s+contents: write/);

  for (const job of ['release-mac', 'release-win', 'release-linux']) {
    const start = RELEASE_WORKFLOW.indexOf(`  ${job}:\n`);
    const next = RELEASE_WORKFLOW.indexOf('\n  release-', start + 1);
    const block = RELEASE_WORKFLOW.slice(start, next < 0 ? RELEASE_WORKFLOW.length : next);
    assert.match(block, /^    permissions:\s*\n      contents: write$/m, `${job} must own the release upload permission`);
  }
});

test('AppImage signing revalidates exact release asset and uploaded bundle identity at every boundary', () => {
  const jobStart = APPIMAGE_SIGNING_WORKFLOW.indexOf('  sign-linux-appimage:');
  assert.ok(jobStart >= 0, 'AppImage signing job must remain present');
  const job = APPIMAGE_SIGNING_WORKFLOW.slice(jobStart);
  assert.ok(job.includes('echo "asset_id=$asset_id"'), 'download step must export the immutable GitHub asset id');
  assert.ok(job.includes('echo "asset_size=$asset_size"'), 'download step must export the GitHub asset size');
  assert.ok(job.includes('echo "asset_digest=$asset_digest"'), 'download step must export the GitHub asset digest');
  assert.ok(job.includes('APPIMAGE_ASSET_ID: ${{ steps.artifact.outputs.asset_id }}'));
  assert.ok(job.includes('APPIMAGE_ASSET_SIZE: ${{ steps.artifact.outputs.asset_size }}'));
  assert.ok(job.includes('APPIMAGE_ASSET_DIGEST: ${{ steps.artifact.outputs.asset_digest }}'));

  const cosignVerify = job.indexOf('cosign verify-blob "$APPIMAGE_PATH"');
  const bundleHash = job.indexOf('bundle_sha256="$(sha256sum "$BUNDLE_PATH"');
  const preSign = job.indexOf('Re-verify release tag immediately before requesting a signing identity');
  const sign = job.indexOf('cosign sign-blob --yes');
  const preUpload = job.indexOf('Re-verify tag and draft target immediately before bundle upload');
  const localBundleHash = job.indexOf('current_bundle_sha256="$(sha256sum "$BUNDLE_PATH"');
  const upload = job.indexOf('gh release upload "$RELEASE_TAG"');
  const postUpload = job.indexOf('release_after="$RUNNER_TEMP/open-bot-appimage/release-after.json"');
  const beforeSignFailure = job.indexOf('AppImage release asset changed after download; refusing to sign.');
  const beforeUploadFailure = job.indexOf('AppImage release asset changed during signing; refusing to upload its bundle.');
  const afterUploadFailure = job.indexOf('AppImage asset identity or Sigstore bundle changed before post-upload confirmation.');

  assert.ok(cosignVerify >= 0 && bundleHash > cosignVerify && bundleHash < preUpload,
    'the bundle digest must be captured only after local Cosign verification succeeds');
  assert.ok(job.includes('echo "bundle_size=$bundle_size" >> "$GITHUB_OUTPUT"'));
  assert.ok(job.includes('echo "bundle_sha256=$bundle_sha256" >> "$GITHUB_OUTPUT"'));
  assert.ok(job.includes('BUNDLE_SIZE: ${{ steps.signing.outputs.bundle_size }}'));
  assert.ok(job.includes('BUNDLE_SHA256: ${{ steps.signing.outputs.bundle_sha256 }}'));
  assert.ok(preSign >= 0 && beforeSignFailure > preSign && beforeSignFailure < sign,
    'the asset id/size/digest must be revalidated before requesting the OIDC signing identity');
  assert.ok(preUpload > sign && beforeUploadFailure > preUpload && beforeUploadFailure < upload,
    'the AppImage asset must be revalidated after signing and before bundle upload');
  assert.ok(localBundleHash > preUpload && localBundleHash < upload,
    'the local verified bundle bytes must be rechecked immediately before upload');
  assert.ok(job.includes('"$current_bundle_size" == "$BUNDLE_SIZE"') && job.includes('"$current_bundle_sha256" == "$BUNDLE_SHA256"'),
    'the exact local bundle bytes must still match their verified digest and size before upload');
  assert.ok(afterUploadFailure > upload && postUpload > upload,
    'the same AppImage and Sigstore bundle assets must be confirmed after upload');
  assert.ok(job.includes('--arg bundle_size "$BUNDLE_SIZE" --arg bundle_digest "sha256:$BUNDLE_SHA256"'),
    'post-upload API verification must compare against the locally verified bundle digest and size');
  assert.ok(job.includes('(.size | tostring) == $bundle_size and .digest == $bundle_digest'),
    'the uploaded Release asset must match the exact local bundle size and SHA-256');
  assert.equal(job.split('([.assets[]? | select(.name == $bundle)] | length == 1)').length - 1, 1,
    'post-upload confirmation must require exactly one bundle asset');
  assert.equal(job.split('([.assets[]? | select(.name == $name)] | length == 1)').length - 1, 3,
    'each signing boundary must require exactly one asset with the requested filename');
  assert.equal(job.split('(.id | tostring) == $asset_id').length - 1, 3,
    'each signing boundary must match the original AppImage asset id');
  assert.equal(job.split('(.size | tostring) == $asset_size').length - 1, 3,
    'each signing boundary must match the original AppImage asset size');
  assert.equal(job.split('.digest == $asset_digest').length - 1, 3,
    'each signing boundary must match the original AppImage API digest');
});

test('AppImage release summary labels the binary and Sigstore bundle separately', () => {
  const jobStart = APPIMAGE_SIGNING_WORKFLOW.indexOf('  sign-linux-appimage:');
  assert.ok(jobStart >= 0, 'AppImage signing job must remain present');
  const job = APPIMAGE_SIGNING_WORKFLOW.slice(jobStart);
  assert.ok(job.includes('echo "- AppImage: `$APPIMAGE_NAME`"'));
  assert.ok(job.includes('echo "- Sigstore bundle: `$BUNDLE_NAME`"'));
});


test('Cosign refuses AppImages without exact protected-main build provenance', () => {
  const jobStart = APPIMAGE_SIGNING_WORKFLOW.indexOf('  sign-linux-appimage:');
  assert.ok(jobStart >= 0, 'AppImage signing job must remain present');
  const job = APPIMAGE_SIGNING_WORKFLOW.slice(jobStart);
  assert.match(job, /^      attestations: read$/m, 'signing job must explicitly read repository build attestations');
  const verify = job.indexOf('Verify the exact AppImage build provenance before signing');
  const cosign = job.indexOf('cosign sign-blob --yes');
  assert.ok(verify >= 0 && cosign > verify, 'provenance verification must precede Cosign identity/signing');
  const block = job.slice(verify, cosign);
  assert.ok(block.includes('gh attestation verify "$APPIMAGE_PATH"'));
  assert.ok(block.includes('--repo "$GITHUB_REPOSITORY"'));
  assert.ok(block.includes('--signer-workflow "$GITHUB_REPOSITORY/.github/workflows/native-draft-release.yml"'));
  assert.ok(block.includes('--source-ref "refs/heads/main"'));
  assert.ok(block.includes('--source-digest "$GITHUB_SHA"'));
  assert.ok(block.includes('--deny-self-hosted-runners'));
  assert.ok(block.includes('GH_TOKEN: ${{ github.token }}'));

  const signStepStart = job.indexOf('Sign and locally verify the AppImage bundle');
  const signStep = job.slice(signStepStart, cosign);
  const rehash = job.indexOf('sha256sum "$APPIMAGE_PATH"', signStepStart);
  assert.ok(signStepStart >= 0 && rehash > signStepStart && rehash < cosign,
    'downloaded bytes must be rehashed immediately before Cosign');
  assert.ok(signStep.includes('EXPECTED_SHA256: ${{ steps.artifact.outputs.sha256 }}'));
  assert.ok(signStep.includes('The verified AppImage bytes changed before Cosign signing.'));
});

test('native draft packaging and AppImage signing serialize asset mutations per release tag', () => {
  const sharedGroup = 'native-draft-release-${{ inputs.release_tag }}';
  assert.ok(RELEASE_WORKFLOW.includes('group: ' + sharedGroup),
    'native platform uploads must share one per-tag release mutation lock');
  assert.ok(APPIMAGE_SIGNING_WORKFLOW.includes('group: ' + sharedGroup),
    'AppImage signing must serialize with native platform uploads for the same draft tag');
  assert.ok(RELEASE_WORKFLOW.includes('cancel-in-progress: false'));
  assert.ok(APPIMAGE_SIGNING_WORKFLOW.includes('cancel-in-progress: false'));
});


test('AppImage signing checks out immutable main and verifies the version tag at every signing boundary', () => {
  const jobStart = APPIMAGE_SIGNING_WORKFLOW.indexOf('  sign-linux-appimage:');
  assert.ok(jobStart >= 0, 'AppImage signing job must remain present');
  const job = APPIMAGE_SIGNING_WORKFLOW.slice(jobStart);
  assert.ok(job.includes('uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803'), 'sign workflow must pin actions/checkout to an immutable SHA');
  assert.ok(job.includes('ref: ${{ github.sha }}'), 'signing workflow must check out the immutable dispatch SHA');
  assert.match(job, /^    environment: release$/m);
  assert.equal(job.split('node scripts/verify-release-tag.mjs').length - 1, 5);
  assert.match(job, /^      id-token: write$/m);
});
