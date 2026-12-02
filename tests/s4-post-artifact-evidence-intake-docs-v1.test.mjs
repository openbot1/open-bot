import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const contract = fs.readFileSync(
  path.join(here, '..', 'docs', 'ops', 'S4-POST-ARTIFACT-EVIDENCE-INTAKE-CONTRACT.md'),
  'utf8',
);

test('1. This is pre-artifact documentation, not S4 native acceptance', () => {
  assert.ok(contract.includes('S4 Post-Artifact Evidence Intake & Adjudication Contract'));
  assert.ok(contract.includes('documentation and static-contract slice'));
  assert.ok(contract.includes('does not perform S4 Native Acceptance'));
  assert.ok(contract.includes('S4 Native Acceptance remains BLOCKED'));
  assert.ok(contract.includes('Keep the PR Open/Draft/HOLD'));
});

test('2. One immutable candidate identity is required', () => {
  assert.ok(contract.includes('one immutable candidate'));
  assert.ok(contract.includes('Full source commit SHA'));
  assert.ok(contract.includes('immutable candidate/snapshot SHA'));
  assert.ok(contract.includes('candidate manifest'));
  assert.ok(contract.includes('same candidate'));
});

test('3. CI evidence must bind to the exact head SHA', () => {
  assert.ok(contract.includes('workflow run ID, job IDs, exact head SHA'));
  assert.ok(contract.includes('conclusion, and completion timestamp'));
  assert.ok(contract.includes('Queued, pending, cancelled'));
  assert.ok(contract.includes('stale-SHA'));
});

test('4. Artifact identity and digest are independently recorded', () => {
  assert.ok(contract.includes('Artifact filename, package type'));
  assert.ok(contract.includes('byte size, download source'));
  assert.ok(contract.includes('independently recomputed SHA-256'));
  assert.ok(contract.includes('Compute SHA-256 from the downloaded bytes'));
  assert.ok(contract.includes('retain all values, not only a boolean'));
});

test('5. Chain of custody preserves origin and redirects', () => {
  assert.ok(contract.includes('original release URL'));
  assert.ok(contract.includes('Record redirects and final origin'));
  assert.ok(contract.includes('reject a lookalike host'));
  assert.ok(contract.includes('downloader, host, timestamp'));
});

test('6. Signing and provenance are separate trust checks', () => {
  assert.ok(contract.includes('detached signature'));
  assert.ok(contract.includes('expected publisher identity'));
  assert.ok(contract.includes('Verify provenance/attestation subject digest'));
  assert.ok(contract.includes('A valid signature alone does not prove source provenance'));
  assert.ok(contract.includes('provenance alone does not prove'));
});

test('7. Windows, macOS and Linux evidence remain distinct', () => {
  assert.ok(contract.includes('**Windows:** Authenticode verification output'));
  assert.ok(contract.includes('**macOS:** Developer ID signature verification'));
  assert.ok(contract.includes('notarization result'));
  assert.ok(contract.includes('Gatekeeper assessment'));
  assert.ok(contract.includes('**Linux:** approved signing/provenance verification'));
  assert.ok(contract.includes('Do not infer one platform\'s trust result from another platform'));
});

test('8. Architecture-specific coverage is mandatory', () => {
  assert.ok(contract.includes('every supported release artifact and target architecture'));
  assert.ok(contract.includes('Do not infer ARM64 acceptance from an x64 run'));
  assert.ok(contract.includes('A missing platform packet is BLOCKED, not PASS'));
});

test('9. Native scenarios bind to the exact artifact digest', () => {
  assert.ok(contract.includes('exact artifact digest and candidate SHA'));
  assert.ok(contract.includes('Clean install and first launch'));
  assert.ok(contract.includes('Upgrade from the previous supported version'));
  assert.ok(contract.includes('User-data preservation and migration correctness'));
  assert.ok(contract.includes('Rollback or forward-fix rehearsal'));
});

test('10. Mocks and static checks cannot satisfy native acceptance', () => {
  assert.ok(contract.includes('A mock feed, simulated installer'));
  assert.ok(contract.includes('static documentation guard'));
  assert.ok(contract.includes('cannot satisfy a native scenario'));
});

test('11. Result vocabulary is explicit and constrained', () => {
  assert.ok(contract.includes('**PASS:**'));
  assert.ok(contract.includes('**FAIL:**'));
  assert.ok(contract.includes('**BLOCKED:**'));
  assert.ok(contract.includes('**NOT RUN:**'));
  assert.ok(contract.includes('**NOT APPLICABLE:**'));
  assert.ok(contract.includes('A retry does not erase an earlier failure'));
});

test('12. Stop conditions preserve HOLD', () => {
  assert.ok(contract.includes('Keep HOLD and stop adjudication'));
  assert.ok(contract.includes('Candidate SHA, release tag, artifact digest'));
  assert.ok(contract.includes('Signature, publisher identity, certificate chain'));
  assert.ok(contract.includes('Required OS/architecture coverage is missing'));
  assert.ok(contract.includes('no named owner, rationale, expiry/review date'));
});

test('13. Evidence index includes retention and access control', () => {
  assert.ok(contract.includes('Evidence index and retention'));
  assert.ok(contract.includes('Workflow/run/job IDs'));
  assert.ok(contract.includes('Evidence URI, access controls, retention period'));
  assert.ok(contract.includes('Never store signing secrets, private keys, access tokens'));
});

test('14. Existing S3, S4 and updater boundaries are preserved', () => {
  assert.ok(contract.includes('downstream of S3 artifact production'));
  assert.ok(contract.includes('upstream of S4 native acceptance adjudication'));
  assert.ok(contract.includes('UPDATE-DISCOVERY-MANUAL-HANDOFF-ACCEPTANCE.md'));
  assert.ok(contract.includes('docs/RELEASING.md'));
  assert.ok(contract.includes('clean-install and upgrade procedures'));
});

test('15. No artifact, native test, CI, or GO is claimed', () => {
  assert.ok(contract.includes('HOLD — PRE-ARTIFACT CONTRACT ONLY'));
  assert.ok(contract.includes('No signed/notarized artifact was available'));
  assert.ok(contract.includes('No artifact was downloaded, hashed, installed, or executed'));
  assert.ok(contract.includes('No native platform test, signing, notarization, CI dispatch'));
  assert.ok(contract.includes('Keep the PR Open/Draft/HOLD'));
});
