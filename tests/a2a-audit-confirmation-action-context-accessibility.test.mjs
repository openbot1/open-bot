/** Source-contract checks for peer/task-specific A2A confirmation actions. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/A2aAuditV29Panel.tsx'), 'utf8');

test('A2A confirmation approval identifies the action, peer and task', () => {
  assert.ok(source.includes("aria-label={`${t('fleet.v29.approve')} — ${request.action} — ${request.peerId} — ${request.taskId}`}"));
  assert.ok(source.includes('onClick={() => onApprove(request.id)}'));
});

test('A2A confirmation denial identifies the action, peer and task', () => {
  assert.ok(source.includes("aria-label={`${t('fleet.v29.deny')} — ${request.action} — ${request.peerId} — ${request.taskId}`}"));
  assert.ok(source.includes('onClick={() => onDeny(request.id)}'));
});
