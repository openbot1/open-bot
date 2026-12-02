import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dossier = fs.readFileSync(
  path.join(here, '..', 'docs', 'ops', 'SIGNING-NOTARIZATION-ACCEPTANCE.md'),
  'utf8',
);

test('1. S3 is a documentation contract, not signing authorization or execution', () => {
  assert.ok(dossier.includes('Signing & Notarization — Acceptance Contract'));
  assert.ok(dossier.includes('HOLD — signing and notarization are not authorized or performed'));
  assert.ok(dossier.includes('documentation and evidence contract only'));
  assert.ok(dossier.includes('does not sign files'));
  assert.ok(dossier.includes('This slice does not sign files'));
});

test('2. Existing platform procedures remain authoritative', () => {
  assert.ok(dossier.includes('docs/WINDOWS-AUTHENTICODE-VERIFICATION.md'));
  assert.ok(dossier.includes('docs/LINUX-APPIMAGE-SIGNING.md'));
  assert.ok(dossier.includes('docs/RELEASING.md'));
  assert.ok(dossier.includes('resolve the discrepancy before execution'));
});

test('3. Snapshot reconciliation is a mandatory predecessor', () => {
  assert.ok(dossier.includes('Snapshot reconciliation:'));
  assert.ok(dossier.includes('full commit SHA, tree SHA, path/blob/mode manifest'));
  assert.ok(dossier.includes('final source snapshot is read back from GitHub'));
});

test('4. Immutable RC and Exact-SHA CI are mandatory predecessors', () => {
  assert.ok(dossier.includes('Immutable RC:'));
  assert.ok(dossier.includes('canonical manifest path and SHA-256'));
  assert.ok(dossier.includes('Exact-SHA CI:'));
  assert.ok(dossier.includes('accepted PASS conclusions'));
});

test('5. Drift-26 must be fully adjudicated before S3 execution', () => {
  assert.ok(dossier.includes('Drift-26 adjudication:'));
  assert.ok(dossier.includes('10 office fixtures'));
  assert.ok(dossier.includes('8 EventLog evidence images'));
  assert.ok(dossier.includes('8 executable-mode corrections'));
  assert.ok(dossier.includes('No partial omission is accepted'));
});

test('6. Pending push and unresolved payloads block execution, not documentation review', () => {
  assert.ok(dossier.includes('pending push'));
  assert.ok(dossier.includes('unresolved Drift-26 payload'));
  assert.ok(dossier.includes('The signing contract may be reviewed as documentation'));
  assert.ok(dossier.includes('does not make this slice land-ready'));
});

test('7. All signing records bind to one frozen candidate and manifest', () => {
  assert.ok(dossier.includes('full 40-character source commit SHA'));
  assert.ok(dossier.includes('full Git tree SHA'));
  assert.ok(dossier.includes('manifest SHA-256'));
  assert.ok(dossier.includes('same frozen source SHA'));
  assert.ok(dossier.includes('a new candidate identity'));
});

test('8. Windows Authenticode acceptance is explicit and fail-closed', () => {
  assert.ok(dossier.includes('Get-AuthenticodeSignature'));
  assert.ok(dossier.includes('Status = Valid'));
  assert.ok(dossier.includes('approved thumbprint'));
  assert.ok(dossier.includes('SignTool'));
  assert.ok(dossier.includes('require exit code 0'));
  assert.ok(dossier.includes('timestamp'));
});

test('9. macOS signing and notarization require final native verification', () => {
  assert.ok(dossier.includes('Developer ID'));
  assert.ok(dossier.includes('hardened-runtime'));
  assert.ok(dossier.includes('Apple notarization'));
  assert.ok(dossier.includes('staple the ticket'));
  assert.ok(dossier.includes('Gatekeeper assessment'));
  assert.ok(dossier.includes('notarization submission is not acceptance'));
});

test('10. Linux Sigstore evidence is bounded to exact AppImage bytes', () => {
  assert.ok(dossier.includes('Sigstore/Cosign'));
  assert.ok(dossier.includes('exact uploaded draft-release AppImage bytes'));
  assert.ok(dossier.includes('expected workflow identity and OIDC issuer'));
  assert.ok(dossier.includes('not Linux desktop code-signing trust'));
});

test('11. Evidence packet includes artifact digests and independent byte reconciliation', () => {
  assert.ok(dossier.includes('pre-signing and final SHA-256 values'));
  assert.ok(dossier.includes('Independent downloaded-byte reconciliation results'));
  assert.ok(dossier.includes('one immutable evidence packet per candidate and platform artifact'));
  assert.ok(dossier.includes('private keys'));
});

test('12. Independent review is required for every platform artifact', () => {
  assert.ok(dossier.includes('An independent reviewer must verify'));
  assert.ok(dossier.includes('same approved candidate'));
  assert.ok(dossier.includes('explicit acceptance or rejection'));
});

test('13. Aggregate PASS and stop conditions fail closed', () => {
  assert.ok(dossier.includes('S3 is PASS only when'));
  assert.ok(dossier.includes('Pending submissions or missing results are PENDING/BLOCKED, never PASS'));
  assert.ok(dossier.includes('Keep the release gate HOLD'));
  assert.ok(dossier.includes('Never overwrite earlier failures'));
});

test('14. Handoff remains Native acceptance, Operational/security sign-off, then owner GO', () => {
  assert.ok(dossier.includes('Native acceptance'));
  assert.ok(dossier.includes('Operational/security sign-off'));
  assert.ok(dossier.includes('explicit release-owner GO/HOLD decision'));
  assert.ok(dossier.includes('accountable release owner'));
});

test('15. S3 is independent as documentation but blocked for execution', () => {
  assert.ok(dossier.includes('prepared independently of the unresolved Drift-26 binary payloads'));
  assert.ok(dossier.includes('pending snapshot-push approval'));
  assert.ok(dossier.includes('It does not resolve Drift-26'));
  assert.ok(dossier.includes('cannot be executed until all four predecessor gates'));
});

test('16. No build, signing, notarization or native acceptance is claimed', () => {
  assert.ok(dossier.includes('S3 EXECUTION NOT STARTED'));
  assert.ok(dossier.includes('did not access the operator\'s local filesystem'));
  assert.ok(dossier.includes('access signing credentials, sign, notarize, staple, publish'));
  assert.ok(dossier.includes('dispatch CI, execute tests'));
  assert.ok(dossier.includes('Static source inspection is not test execution'));
});
