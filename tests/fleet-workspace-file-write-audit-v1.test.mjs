import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';

import { fakeMachineProfile } from '../packages/core/dist/compute/probe.js';
import {
  FleetManager,
  readFleetAuditEvents,
  verifyFleetAuditLog,
  withFleetAuditTransaction,
} from '../packages/core/dist/fleet/index.js';

test('FleetManager.writeWorkspaceFile requires a write-ahead audit lease before changing workspace data', async () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-workspace-write-audit-'));
  const manager = new FleetManager({
    rootDir,
    probeFn: async () => fakeMachineProfile(),
  });

  try {
    const workspace = await manager.createWorkspace({
      name: 'workspace-write-audit',
      osUser: 'workspace-write-audit',
    }, 'fixture');
    const filePath = path.join(workspace.rootDir, 'notes.txt');
    fs.writeFileSync(filePath, 'before', 'utf8');

    assert.throws(
      () => withFleetAuditTransaction(
        rootDir,
        { actor: 'lease-holder', action: 'test.audit-holder', target: 'fleet' },
        () => manager.writeWorkspaceFile(workspace.id, 'notes.txt', 'must-not-apply', 'writer'),
      ),
      /already held by an async mutation in this process/,
      'a nested writer must fail before entering the workspace mutation callback',
    );
    assert.equal(fs.readFileSync(filePath, 'utf8'), 'before',
      'a held audit lease must prevent any workspace file mutation');

    const afterDeniedAttempt = readFleetAuditEvents(rootDir);
    assert.deepEqual(afterDeniedAttempt.slice(-2).map((event) => event.action), [
      'test.audit-holder.requested',
      'test.audit-holder.failed',
    ]);
    assert.equal(verifyFleetAuditLog(rootDir).ok, true);

    manager.writeWorkspaceFile(workspace.id, 'notes.txt', 'after', 'writer');
    assert.equal(fs.readFileSync(filePath, 'utf8'), 'after');
    const events = readFleetAuditEvents(rootDir);
    assert.deepEqual(events.slice(-2).map((event) => event.action), [
      'file.write.requested',
      'file.write.applied',
    ]);
    assert.equal(events.at(-2).detail?.phase, 'requested');
    assert.equal(events.at(-1).detail?.phase, 'applied');
    assert.equal(events.at(-2).detail?.transactionId, events.at(-1).detail?.transactionId);
    assert.equal(events.at(-1).detail?.bytes, Buffer.byteLength('after', 'utf8'));
    assert.equal(verifyFleetAuditLog(rootDir).ok, true);
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
