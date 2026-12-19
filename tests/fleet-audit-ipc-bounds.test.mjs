import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  appendFleetAuditEvent,
  appendFleetDecision,
  listFleetAuditEvents,
  listFleetDecisions,
  projectFleetAuditRendererEvent,
  projectFleetDecisionRendererEvent,
} from '../packages/core/dist/fleet/index.js';

test('Fleet audit renderer query returns a bounded newest tail and projection excludes raw detail', () => {
  const root = mkdtempSync(join(tmpdir(), 'fleet-audit-ipc-bounds-'));
  try {
    for (let index = 0; index < 107; index += 1) {
      appendFleetAuditEvent(root, {
        actor: 'operator',
        action: index === 106 ? 'workspace.rename.requested' : 'workspace.rename',
        target: 'workspace:alpha',
        detail: {
          phase: index === 106 ? 'requested' : 'applied',
          ...(index === 106 ? { transactionId: 'fleet-tx-01234567-89ab-cdef-0123-456789abcdef' } : {}),
          secret: 'MUST_NOT_CROSS_IPC',
          path: '/private/fleet/workspaces/alpha',
          oversizedContext: 'x'.repeat(4096),
        },
      });
    }

    assert.equal(listFleetAuditEvents(root).length, 107, 'non-renderer callers retain full audit history by default');
    const records = listFleetAuditEvents(root, { limit: 100 });
    assert.equal(records.length, 100);
    assert.equal(records[0].seq, 8);
    assert.equal(records.at(-1).seq, 107);

    const projected = records.map(projectFleetAuditRendererEvent);
    const last = projected.at(-1);
    assert.equal(last?.phase, 'requested');
    assert.equal(last?.transactionId, 'fleet-tx-01234567-89ab-cdef-0123-456789abcdef');
    assert.deepEqual(
      Object.keys(last ?? {}).sort(),
      ['action', 'actor', 'at', 'id', 'phase', 'seq', 'target', 'transactionId'].sort(),
    );
    const serialized = JSON.stringify(projected);
    assert.ok(serialized.length < 80_000, 'bounded projection must not include oversized detail blobs');
    assert.equal(serialized.includes('MUST_NOT_CROSS_IPC'), false);
    assert.equal(serialized.includes('/private/fleet/workspaces/alpha'), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Fleet audit renderer projection derives terminal phases from action suffixes', () => {
  const projected = projectFleetAuditRendererEvent({
    id: 'audit-event-1',
    seq: 1,
    at: Date.now(),
    actor: 'operator',
    action: 'workspace.rename.applied',
    target: 'workspace:alpha',
    prevHash: '0'.repeat(64),
    hash: '1'.repeat(64),
  });
  assert.equal(projected.phase, 'applied');
  assert.equal('detail' in projected, false);
});

test('Fleet decision IPC projection is bounded and excludes arbitrary reason/detail fields', () => {
  const root = mkdtempSync(join(tmpdir(), 'fleet-decision-ipc-bounds-'));
  try {
    for (let index = 0; index < 105; index += 1) {
      appendFleetDecision(root, {
        actor: 'operator',
        action: 'workspace.create',
        target: `workspace:${index}`,
        decision: index % 2 === 0 ? 'allow' : 'deny',
        reason: 'SENSITIVE_REASON_' + 'r'.repeat(2048),
      });
    }
    const records = listFleetDecisions(root, { limit: 100 });
    assert.equal(records.length, 100);
    assert.equal(records[0].seq, 6);
    assert.equal(records.at(-1).seq, 105);
    const projected = records.map(projectFleetDecisionRendererEvent);
    const serialized = JSON.stringify(projected);
    assert.ok(serialized.length < 50_000);
    assert.equal(serialized.includes('SENSITIVE_REASON_'), false);
    assert.equal('reason' in (projected[0] ?? {}), false);
    assert.equal('detail' in (projected[0] ?? {}), false);
    assert.deepEqual(
      Object.keys(projected[0] ?? {}).sort(),
      ['action', 'actor', 'at', 'decision', 'id', 'seq', 'target'].sort(),
    );
    assert.equal(listFleetDecisions(root).length, 105, 'core callers retain full decisions unless they request a cap');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Fleet audit list clamps caller-supplied limits', () => {
  const root = mkdtempSync(join(tmpdir(), 'fleet-audit-limit-'));
  try {
    for (let index = 0; index < 4; index += 1) {
      appendFleetAuditEvent(root, {
        actor: 'operator',
        action: 'workspace.rename',
        target: `workspace:${index}`,
      });
    }
    assert.equal(listFleetAuditEvents(root, { limit: 0 }).length, 1);
    assert.equal(listFleetAuditEvents(root, { limit: 99_999 }).length, 4);
    assert.equal(listFleetAuditEvents(root).length, 4);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
