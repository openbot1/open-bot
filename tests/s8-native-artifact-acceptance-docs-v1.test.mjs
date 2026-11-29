import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const record = readFileSync(new URL('../docs/ops/S8-NATIVE-ARTIFACT-ACCEPTANCE-RECORD.md', import.meta.url), 'utf8');

test('S8 record declares a HOLD-only evidence-template boundary', () => {
  assert.ok(record.includes('HOLD — template and static contract only; no artifact is accepted'));
  assert.ok(record.includes('does not build, download, sign, notarize, install, execute, publish, or approve binaries'));
  assert.ok(record.includes('A completed form, static guard, CI result, checksum, mock installer, or source-level test is not native acceptance.'));
});

test('S8 record binds evidence to one immutable candidate', () => {
  assert.ok(record.includes('Full source commit SHA'));
  assert.ok(record.includes('Immutable candidate / manifest SHA'));
  assert.ok(record.includes('same immutable candidate'));
  assert.ok(record.includes('A tag that moves, a missing full SHA, or evidence from mixed candidates is a STOP condition.'));
});

test('S8 record inventories exact artifacts and independently computed digests', () => {
  assert.ok(record.includes('Artifact filename'));
  assert.ok(record.includes('Byte size'));
  assert.ok(record.includes('SHA-256 from downloaded bytes'));
  assert.ok(record.includes('Compute SHA-256 independently from the exact downloaded bytes.'));
  assert.ok(record.includes('An API-provided digest is a comparison value, not proof of signature authenticity.'));
});

test('S8 record separates Windows native trust and acceptance', () => {
  assert.ok(record.includes('### Windows x64'));
  assert.ok(record.includes('Authenticode status and full verifier output'));
  assert.ok(record.includes('Expected publisher identity, certificate subject/thumbprint and chain result'));
  assert.ok(record.includes('Clean install and first launch: NOT RUN'));
});

test('S8 record separates macOS signing, notarization, stapling and Gatekeeper', () => {
  assert.ok(record.includes('### macOS arm64 and x64'));
  assert.ok(record.includes('Developer ID identity and certificate-chain result'));
  assert.ok(record.includes('Notarization submission ID, status and log reference'));
  assert.ok(record.includes('Stapler validation target and result'));
  assert.ok(record.includes('Gatekeeper assessment result'));
});

test('S8 record explicitly preserves the unsigned Linux boundary', () => {
  assert.ok(record.includes('### Linux x64'));
  assert.ok(record.includes('Signature status: NOT CONFIGURED BY CURRENT RELEASE PROCEDURE'));
  assert.ok(record.includes('Do not label it signed or treat a checksum as a digital signature.'));
  assert.ok(record.includes('explicit release-owner decision'));
});

test('S8 record requires scenario evidence bound to exact artifact bytes', () => {
  assert.ok(record.includes('Scenario evidence — bind every run to exact bytes'));
  assert.ok(record.includes('independently computed artifact SHA-256'));
  assert.ok(record.includes('operator and independent reviewer'));
  assert.ok(record.includes('A scenario is PASS only when it ran on the exact recorded artifact'));
});

test('S8 record defines STOP conditions and non-PASS pending states', () => {
  assert.ok(record.includes('STOP and keep HOLD'));
  assert.ok(record.includes('Queued, pending, cancelled, skipped, partial, stale-SHA, unsigned, or unreviewed evidence is never PASS.'));
  assert.ok(record.includes('Preserve failed attempts and retries'));
});

test('S8 record defines result vocabulary and withholds publication approval', () => {
  assert.ok(record.includes('**PASS:**'));
  assert.ok(record.includes('**FAIL:**'));
  assert.ok(record.includes('**BLOCKED:**'));
  assert.ok(record.includes('**NOT RUN:**'));
  assert.ok(record.includes('**NOT APPLICABLE:**'));
  assert.ok(record.includes('Final candidate disposition: **HOLD — NOT ACCEPTED**.'));
  assert.ok(record.includes('Publication authorization: NOT GRANTED.'));
});

test('S8 record does not claim updater auto-install or release implementation', () => {
  assert.ok(record.includes('discovery plus manual handoff'));
  assert.ok(record.includes('does not implement automatic download, signature verification during update, installation, rollback, or self-update.'));
});

test('S8 record references the existing release procedure and prior S4 intake gate', () => {
  assert.ok(record.includes('S4 remains the post-artifact evidence-intake and adjudication contract.'));
  assert.ok(record.includes('`docs/RELEASING.md`'));
  assert.ok(record.includes('Developer ID signing and Apple notarization'));
  assert.ok(record.includes('Authenticode for Windows'));
});

test('S8 record states exactly what the static guard cannot prove', () => {
  assert.ok(record.includes('static Node documentation guard'));
  assert.ok(record.includes('does not execute native tests, inspect binary bytes, verify signatures, prove notarization, validate provenance, or approve a release.'));
  assert.ok(record.includes('NOT RUN / BLOCKED'));
});
