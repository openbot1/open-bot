import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const contract = fs.readFileSync(
  path.join(here, '..', 'docs', 'ops', 'S5-PRODUCTION-SNAPSHOT-MANIFEST-HASH-ONLY.md'),
  'utf8',
);

test('1. Contract is hash-only and not a populated manifest', () => {
  assert.ok(contract.includes('Production Snapshot Manifest — Hash-Only Contract'));
  assert.ok(contract.includes('path-level metadata and cryptographic digests'));
  assert.ok(contract.includes('not file contents or binary payloads'));
  assert.ok(contract.includes('does not contain a populated production manifest'));
  assert.ok(contract.includes('HOLD — contract only'));
});

test('2. Source and target identity use full immutable SHAs', () => {
  assert.ok(contract.includes('Full 40-character source commit SHA'));
  assert.ok(contract.includes('Full Git tree SHA'));
  assert.ok(contract.includes('Full SHA observed before an authorized update'));
  assert.ok(contract.includes('abbreviated SHA, branch name, mutable tag'));
});

test('3. Top-level manifest fields are specified', () => {
  assert.ok(contract.includes('schema_version'));
  assert.ok(contract.includes('repository'));
  assert.ok(contract.includes('source_commit'));
  assert.ok(contract.includes('source_tree'));
  assert.ok(contract.includes('target_ref'));
  assert.ok(contract.includes('target_base_commit'));
  assert.ok(contract.includes('created_at_utc'));
  assert.ok(contract.includes('manifest_sha256'));
});

test('4. Entry fields preserve path, change, mode and digest', () => {
  assert.ok(contract.includes('path: normalized repository-relative path'));
  assert.ok(contract.includes('change: one of added, modified, deleted, or unchanged'));
  assert.ok(contract.includes('mode: exact Git file mode'));
  assert.ok(contract.includes('size_bytes: byte length'));
  assert.ok(contract.includes('sha256: SHA-256'));
  assert.ok(contract.includes('base_blob_sha: Git blob object ID'));
  assert.ok(contract.includes('source_blob_sha: Git blob object ID'));
  assert.ok(contract.includes('evidence_state: verified, unavailable, or not_applicable'));
});

test('5. Hash and Git blob identities are not conflated', () => {
  assert.ok(contract.includes('A Git blob SHA is an object identity'));
  assert.ok(contract.includes('Keep base_blob_sha, source_blob_sha, and sha256 as separate fields'));
  assert.ok(contract.includes('never copy one into another'));
});

test('6. Raw-byte hashing is deterministic', () => {
  assert.ok(contract.includes('exact raw bytes'));
  assert.ok(contract.includes('before text decoding, newline conversion'));
  assert.ok(contract.includes('stable key ordering'));
  assert.ok(contract.includes('stable entry ordering by normalized path'));
  assert.ok(contract.includes('self-hash field is excluded'));
});

test('7. Change classes have explicit null semantics', () => {
  assert.ok(contract.includes('added, modified, deleted, or unchanged'));
  assert.ok(contract.includes('For deleted entries'));
  assert.ok(contract.includes('For added entries'));
  assert.ok(contract.includes('For modified entries'));
  assert.ok(contract.includes('For unchanged entries'));
});

test('8. Missing bytes are explicit blockers', () => {
  assert.ok(contract.includes('evidence_state to unavailable'));
  assert.ok(contract.includes('leave size_bytes and sha256 null'));
  assert.ok(contract.includes('Never invent, infer, reuse, or copy a digest'));
  assert.ok(contract.includes('An unavailable entry is an explicit blocker'));
  assert.ok(contract.includes('cannot make missing binary content available'));
});

test('9. Inventory completeness cannot silently omit paths', () => {
  assert.ok(contract.includes('entry inventory must be exhaustive'));
  assert.ok(contract.includes('without silently dropping any category'));
  assert.ok(contract.includes('Do not create a partial "complete" manifest'));
  assert.ok(contract.includes('exclusions require explicit owner approval'));
});

test('10. Validation rules are enumerated', () => {
  assert.ok(contract.includes('Every path is normalized, unique'));
  assert.ok(contract.includes('Every entry has a valid change value'));
  assert.ok(contract.includes('Byte count and SHA-256 are both present'));
  assert.ok(contract.includes('No content bytes or prohibited secret values'));
  assert.ok(contract.includes('source commit and tree SHA are full'));
  assert.ok(contract.includes('canonical manifest self-hash recomputes exactly'));
});

test('11. Static guard does not claim local filesystem or hash verification', () => {
  assert.ok(contract.includes('A static schema or documentation guard checks wording and structure only'));
  assert.ok(contract.includes("cannot inspect an operator's local filesystem"));
  assert.ok(contract.includes('compute hashes for unavailable bytes'));
  assert.ok(contract.includes('prove that a later push succeeded'));
});

test('12. Post-update reconciliation is read-back based', () => {
  assert.ok(contract.includes('Read the destination ref back from GitHub'));
  assert.ok(contract.includes('Compare the remote tree against the manifest'));
  assert.ok(contract.includes('Require zero missing, extra, or mismatched paths'));
  assert.ok(contract.includes('A successful push response'));
  assert.ok(contract.includes('not reconciliation evidence'));
});

test('13. Security and retention prohibit secret material', () => {
  assert.ok(contract.includes('Do not include secrets, private keys, access tokens'));
  assert.ok(contract.includes('same access controls as release evidence'));
  assert.ok(contract.includes('Retain the canonical manifest'));
  assert.ok(contract.includes('Keep original binary artifacts in their approved artifact store'));
});

test('14. S5 does not replace earlier release gates', () => {
  assert.ok(contract.includes('downstream of source snapshot preparation'));
  assert.ok(contract.includes('upstream of immutable candidate freeze'));
  assert.ok(contract.includes('Snapshot Reconciliation (#67)'));
  assert.ok(contract.includes('Immutable RC (#68)'));
  assert.ok(contract.includes('Exact-SHA CI (#69)'));
  assert.ok(contract.includes('Signing/Notarization (#70)'));
  assert.ok(contract.includes('S4 evidence intake (#72)'));
});

test('15. No push, tests, CI, or production GO is claimed', () => {
  assert.ok(contract.includes('NO POPULATED MANIFEST OR SNAPSHOT RECONCILIATION IS CLAIMED'));
  assert.ok(contract.includes('No file hashes were calculated'));
  assert.ok(contract.includes('No push, build, test execution, CI dispatch'));
  assert.ok(contract.includes('merge, PR closure, or release authorization'));
  assert.ok(contract.includes('Keep the PR Open/Draft/HOLD'));
});
