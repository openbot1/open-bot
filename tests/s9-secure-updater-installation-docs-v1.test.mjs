import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const record = readFileSync(new URL('../docs/ops/S9-SECURE-UPDATER-INSTALLATION-CONTRACT.md', import.meta.url), 'utf8');

test('S9 contract preserves the current manual-handoff and no-install boundary', () => {
  assert.ok(record.includes('HOLD — contract only; self-install remains unimplemented'));
  assert.ok(record.includes('release discovery and manual handoff'));
  assert.ok(record.includes('does not download installers, execute installers, replace application files'));
  assert.ok(record.includes('automatic installation is NOT IMPLEMENTED.'));
});

test('S9 requires an immutable candidate and independently verified bytes', () => {
  assert.ok(record.includes('one immutable candidate record'));
  assert.ok(record.includes('Compute SHA-256 from the bytes actually written to staging'));
  assert.ok(record.includes('independently approved candidate digest'));
  assert.ok(record.includes('Never compare only two values copied from the same API response.'));
});

test('S9 distinguishes metadata consistency from artifact authenticity', () => {
  assert.ok(record.includes('feed-to-metadata consistency check only'));
  assert.ok(record.includes('does **not** download artifact bytes'));
  assert.ok(record.includes('A digest returned by the same GitHub API response is not an independent trust anchor.'));
});

test('S9 requires platform-native publisher verification', () => {
  assert.ok(record.includes('Windows: Authenticode status must be Valid'));
  assert.ok(record.includes('macOS: verify Developer ID identity'));
  assert.ok(record.includes('Linux: current AppImage signing is not configured.'));
  assert.ok(record.includes('SHA-256 alone is insufficient.'));
});

test('S9 fails closed on incomplete or ambiguous verification', () => {
  assert.ok(record.includes('Any failed, unavailable, skipped, stale, or ambiguous trust check must fail closed'));
  assert.ok(record.includes('do not install and do not report success.'));
  assert.ok(record.includes('Queued CI, cancelled jobs, static documentation checks, API metadata digests, and unsigned packages are never installation PASS.'));
});

test('S9 defines private staging and path-substitution defenses', () => {
  assert.ok(record.includes('unique staging directory with restrictive permissions'));
  assert.ok(record.includes('reject path separators, traversal segments'));
  assert.ok(record.includes('Avoid following attacker-controlled symlinks or reparse points.'));
  assert.ok(record.includes('Re-open and re-hash the staged file immediately before launch'));
  assert.ok(record.includes('time-of-check/time-of-use'));
});

test('S9 constrains installer invocation and privilege', () => {
  assert.ok(record.includes('argument arrays (never shell interpolation)'));
  assert.ok(record.includes('least privilege'));
  assert.ok(record.includes('Do not execute a file from an untrusted or user-writable path.'));
});

test('S9 specifies Windows signing and publisher identity requirements', () => {
  assert.ok(record.includes('`Status = Valid`'));
  assert.ok(record.includes('exact approved publisher identity'));
  assert.ok(record.includes('subject and thumbprint'));
});

test('S9 specifies macOS signature, notarization and Gatekeeper requirements', () => {
  assert.ok(record.includes('expected Developer ID Team ID'));
  assert.ok(record.includes('accepted notarization result'));
  assert.ok(record.includes('valid stapled ticket'));
  assert.ok(record.includes('successful Gatekeeper assessment'));
});

test('S9 keeps Linux installation disabled without an approved trust mechanism', () => {
  assert.ok(record.includes('Keep automatic installation disabled for Linux'));
  assert.ok(record.includes('approved signing/provenance mechanism'));
});

test('S9 defines truthful lifecycle states and post-install acceptance', () => {
  for (const state of ['DISCOVERED', 'DOWNLOADING', 'VERIFYING_BYTES', 'VERIFYING_PUBLISHER', 'READY_TO_INSTALL', 'INSTALLING', 'INSTALLED_PENDING_RESTART', 'ACCEPTED', 'FAILED', 'CANCELLED']) {
    assert.ok(record.includes('`' + state + '`'), 'state must be documented: ' + state);
  }
  assert.ok(record.includes('must not claim `installed: true` before post-install acceptance'));
});

test('S9 requires recovery, concurrency and downgrade controls', () => {
  assert.ok(record.includes('rollback or forward-fix behavior'));
  assert.ok(record.includes('Permit only one installation transaction'));
  assert.ok(record.includes('Reject downgrade'));
  assert.ok(record.includes('retry is idempotent'));
});

test('S9 retains S7 and native acceptance prerequisites as blockers', () => {
  assert.ok(record.includes('S7 Drift-26 remains unresolved'));
  assert.ok(record.includes('18 binary files in groups A/B'));
  assert.ok(record.includes('Native host acceptance'));
  assert.ok(record.includes('independent review is missing'));
});

test('S9 explicitly states that the PR is a contract and not an implementation', () => {
  assert.ok(record.includes('security contract and a static documentation regression guard only'));
  assert.ok(record.includes('It does not implement self-install.'));
  assert.ok(record.includes('manual download remains the only supported updater handoff'));
});
