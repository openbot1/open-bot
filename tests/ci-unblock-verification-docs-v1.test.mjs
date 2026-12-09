import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const runbook = fs.readFileSync(path.join(root, 'docs', 'ops', 'CI-UNBLOCK-VERIFICATION.md'), 'utf8');
const workflow = fs.readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8');

test('the runbook keeps the release decision on HOLD', () => {
  assert.match(runbook, /release decision remains \*\*HOLD\*\*/);
  assert.match(runbook, /No GO decision is made by this runbook/);
});

test('the runbook records the current main workflow source identity', () => {
  assert.ok(runbook.includes('c4ec84843448e96ec626304d6383929a85b8a804'));
  assert.ok(runbook.includes('cd4b6d2debaeee02f8e6c592629b03d81dcf33c3'));
});

test('the current workflow defines eight Linux shards', () => {
  assert.match(workflow, /shard:\s*\[1,\s*2,\s*3,\s*4,\s*5,\s*6,\s*7,\s*8\]/);
  assert.match(runbook, /eight test-file shards/);
  assert.match(runbook, /11 jobs per event/);
});

test('the current run register records exact SSRF and UI heads', () => {
  for (const sha of [
    '8ee42f53bb861b7228b9137548f625143fc36b24',
    'a64e3a49cf69ea472f28f05e7c284c7b11402712',
    '3e516c4af422db616abc413f8313bc0ba2ec2840',
  ]) assert.ok(runbook.includes(sha));
});

test('the run register asserts current SSRF and UI exact-head pull-request runs and queue status', () => {
  for (const id of [
    '48234320178',
    '48234344555',
    '48235995750',
  ]) assert.ok(runbook.includes(id));
  assert.match(runbook, /12\s+\|\s+queued/);
  assert.match(runbook, /11\s+\|\s+queued/);
  assert.match(runbook, /285 queued workflow runs.*historical count/s);
  assert.match(runbook, /subsequent live API read-back on 2026-12-09 reported \*\*297 queued workflow runs\*\*/);
  assert.match(runbook, /follow-up comment/);
  assert.match(runbook, /2026-12-07 19:29–20:09 UTC/);
  assert.match(runbook, /not proof that open-bot's \*\*2026-12-09\*\* candidate runs are remnants/);
  assert.match(runbook, /discussion #214987/);
  assert.match(runbook, /#141 → #143 → #144/);
});

test('the runbook does not treat queued jobs as passing checks', () => {
  assert.match(runbook, /no pass is claimed/);
  assert.match(runbook, /It does not mean tests ran/);
});

test('the historical PR 65 Windows failure is scoped to the old merge tree', () => {
  assert.ok(runbook.includes('45909235882'));
  assert.ok(runbook.includes('9d227b016be8d8eb886af53ff942bb65583c1798'));
  assert.ok(runbook.includes('packages/core/src/appVersion.ts'));
  assert.ok(runbook.includes('apps/desktop/src/appVersion.ts'));
  assert.match(runbook, /must not be projected onto a rebased current-main candidate/);
});

test('the runbook records disabled main branch protection as a separate blocker', () => {
  assert.match(runbook, /protected: false/);
  assert.match(runbook, /protection\.enabled: false/);
  assert.match(runbook, /required status check enforcement: off/);
});

test('the workflow evidence procedure prohibits noisy queue workarounds', () => {
  assert.match(runbook, /Do not mass-cancel, mass-rerun/);
  assert.match(runbook, /Do not waive the residual WebRTC\/direct-socket egress question/);
});

test('the security acceptance sections cover browser, webhook and UI residuals', () => {
  assert.match(runbook, /process-level egress boundary/);
  assert.match(runbook, /actual Node HTTP\(S\) transport path/);
  assert.match(runbook, /Electron accessibility-tree\/keyboard review/);
  assert.match(runbook, /dynamic thread-search-result selection now has renderer test source coverage/);
});

test('the authoring boundary does not claim tests or runtime checks were executed', () => {
  assert.match(runbook, /No local test, build, typecheck, or runtime execution was performed/);
  assert.match(runbook, /does not imply success/);
});