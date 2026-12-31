import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/A2aAuditV29Panel.tsx', import.meta.url),
  'utf8',
);

test('A2A audit chain status announces healthy and broken integrity states', () => {
  assert.ok(source.includes("role={view.chainOk ? 'status' : 'alert'}"));
  assert.ok(source.includes('aria-atomic="true"'));
  assert.ok(source.includes('data-testid="a2a-audit-chain-status"'));
  assert.ok(source.includes("view.chainOk ? t('fleet.v29.chainIntact') :"));
  assert.ok(source.includes("t('fleet.v29.chainBroken')"));
  assert.ok(source.includes("view.brokenSeq ?? '?'"));
});

test('A2A confirmation Approve and Deny actions identify action, peer and task', () => {
  assert.ok(source.includes("aria-label={`${t('fleet.v29.approve')} — ${request.action} — ${request.peerId} — ${request.taskId}`}"));
  assert.ok(source.includes("aria-label={`${t('fleet.v29.deny')} — ${request.action} — ${request.peerId} — ${request.taskId}`}"));
  assert.ok(source.includes('onClick={() => onApprove(request.id)}'));
  assert.ok(source.includes('onClick={() => onDeny(request.id)}'));
  assert.ok(source.includes("{t('fleet.v29.approve')}"));
  assert.ok(source.includes("{t('fleet.v29.deny')}"));
});
