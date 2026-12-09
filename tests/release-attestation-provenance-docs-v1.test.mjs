/**
 * Static regression guard for the release artifact attestation policy.
 *
 * These assertions lock the written producer prerequisite and verification
 * policy. They do not create or verify a GitHub attestation for a real artifact.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const GUIDE = fs.readFileSync(
  path.join(process.cwd(), 'docs/RELEASE-ATTESTATION-PROVENANCE.md'),
  'utf8',
);

test('policy covers every final platform artifact and keeps real attestation evidence as a separate gate', () => {
  assert.ok(GUIDE.includes('each macOS arm64 / x64 DMG'));
  assert.ok(GUIDE.includes('Windows x64 NSIS installer'));
  assert.ok(GUIDE.includes('Linux x64 AppImage'));
  assert.ok(GUIDE.includes('no real release run or artifact attestation has been produced or independently verified'));
  assert.ok(GUIDE.includes('Until every final artifact has a matching attestation'));
  assert.ok(GUIDE.includes('result is **HOLD**'));
});

test('producer policy scopes permissions and attests exact final file subjects', () => {
  assert.ok(GUIDE.includes('contents: write'));
  assert.ok(GUIDE.includes('id-token: write'));
  assert.ok(GUIDE.includes('attestations: write'));
  assert.ok(GUIDE.includes('actions/attest'));
  assert.ok(GUIDE.includes('subject-path:'));
  assert.ok(GUIDE.includes('immutable full commit SHA'));
  assert.ok(GUIDE.includes('uses: actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6 # v4.2.2'));
  assert.ok(!GUIDE.includes('uses: actions/attest@v4'), 'operator copy/paste example must not use a floating action ref');
  assert.ok(GUIDE.includes('tag-protection ruleset'));
  assert.ok(GUIDE.includes('GITHUB_SHA'));
});

test('attestation follows packaging and every later byte change requires a new attestation', () => {
  assert.ok(GUIDE.includes('after the existing `npm run release:<target>` command'));
  assert.ok(GUIDE.includes('after the build/notarization command'));
  assert.ok(GUIDE.includes('If a file is modified, rebuilt, signed, stapled or replaced after attestation'));
  assert.ok(GUIDE.includes('generate a new attestation for the new final bytes'));
});

test('verification is scoped to repository, signer workflow, OIDC issuer and SLSA predicate', () => {
  assert.ok(GUIDE.includes('--repo "$REPO"'));
  assert.ok(GUIDE.includes('--signer-workflow "$SIGNER_WORKFLOW"'));
  assert.ok(GUIDE.includes('--cert-oidc-issuer "https://token.actions.githubusercontent.com"'));
  assert.ok(GUIDE.includes('--predicate-type "https://slsa.dev/provenance/v1"'));
});

test('source digest binds to the actual checked-out commit rather than an assumed tag or dispatch ref', () => {
  assert.ok(GUIDE.includes('--source-digest "$SOURCE_SHA"'));
  assert.ok(GUIDE.includes('full commit SHA of the source actually built'));
  assert.ok(GUIDE.includes('Only add --source-ref after'));
  assert.ok(GUIDE.includes('never assert refs/tags/<tag> merely because'));
});

test('online verification avoids bundle mode for the normal repository-identity check', () => {
  assert.ok(GUIDE.includes('Do not use `--bundle` for the normal online release gate'));
  assert.ok(GUIDE.includes('online lookup through the GitHub API'));
});

test('JSON review separates cryptographic certificate evidence from workflow-supplied predicate claims', () => {
  assert.ok(GUIDE.includes('verificationResult'));
  assert.ok(GUIDE.includes('verified timestamps'));
  assert.ok(GUIDE.includes('Treat fields inside statement.predicate as workflow-supplied claims'));
  assert.ok(GUIDE.includes('as an independent trust anchor'));
});

test('pass and hold conditions require exact artifact digest and all independent release gates', () => {
  assert.ok(GUIDE.includes('independently downloaded Release asset'));
  assert.ok(GUIDE.includes('All native signing, notarization, platform verification'));
  assert.ok(GUIDE.includes('No attestation means **not verified**'));
  assert.ok(GUIDE.includes('Keep the GitHub Release in draft'));
});

test('procedure cites GitHub CLI and artifact attestation producer and lifecycle references', () => {
  assert.ok(GUIDE.includes('cli.github.com/manual/gh_attestation_verify'));
  assert.ok(GUIDE.includes('docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations'));
  assert.ok(GUIDE.includes('docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/manage-attestations'));
});
