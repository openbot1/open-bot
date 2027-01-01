/**
 * Focused write-ahead/rollback coverage for FleetManager registry-only
 * mutations. Run after building core:
 *   npm run build --workspace=@open-bot/core
 *   node --test tests/fleet-manager-registry-write-ahead-v1.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import fsDefault from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';

import { fakeMachineProfile } from '../packages/core/dist/compute/probe.js';
import { FleetManager } from '../packages/core/dist/fleet/manager.js';

function makeManager() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-registry-wal-'));
  const manager = new FleetManager({
    rootDir,
    probeFn: async () => fakeMachineProfile(),
  });
  return { rootDir, manager };
}

async function makeManagerWithMember() {
  const context = makeManager();
  const workspace = await context.manager.createWorkspace({ name: 'alice', osUser: 'alice' }, 'root');
  context.manager.addMember(workspace.id, { userId: 'bob', role: 'member' }, 'root');
  return { ...context, workspace };
}

async function dispose(context) {
  await context.manager.dispose();
  fs.rmSync(context.rootDir, { recursive: true, force: true });
}

test('registry mutations refuse before state change when the initial audit append fails', async () => {
  const context = await makeManagerWithMember();
  const { rootDir, manager, workspace } = context;
  try {
    const registryPath = path.join(rootDir, 'fleet.json');
    const auditPath = path.join(rootDir, 'fleet.jsonl');
    const mutations = [
      ['renameWorkspace', () => manager.renameWorkspace(workspace.id, 'alice-renamed', 'root')],
      ['activateWorkspace', () => manager.activateWorkspace(workspace.id, 'root')],
      ['addMember', () => manager.addMember(workspace.id, { userId: 'carol', role: 'member' }, 'root')],
      ['removeMember', () => manager.removeMember(workspace.id, 'bob', 'root')],
      ['setMemberRole', () => manager.setMemberRole(workspace.id, 'bob', 'admin', 'root')],
    ];

    for (const [name, mutate] of mutations) {
      const beforeRegistry = fs.readFileSync(registryPath);
      const beforeAudit = fs.readFileSync(auditPath);
      const originalAppend = fsDefault.appendFileSync;
      try {
        fsDefault.appendFileSync = () => {
          throw new Error('injected fleet audit storage failure');
        };
        syncBuiltinESMExports();
        assert.throws(mutate, /injected fleet audit storage failure/, name);
      } finally {
        fsDefault.appendFileSync = originalAppend;
        syncBuiltinESMExports();
      }
      assert.deepEqual(fs.readFileSync(registryPath), beforeRegistry, `${name}: registry bytes remain unchanged`);
      assert.deepEqual(fs.readFileSync(auditPath), beforeAudit, `${name}: failed intent appends no audit bytes`);
      assert.deepEqual(manager.verifyAudit(), { ok: true, checked: manager.listAudit().length });
    }
  } finally {
    await dispose(context);
  }
});

test('applied-event append failure restores the previous registry and records rollback', async () => {
  const context = await makeManagerWithMember();
  const { rootDir, manager, workspace } = context;
  try {
    const registryPath = path.join(rootDir, 'fleet.json');
    const beforeRegistry = fs.readFileSync(registryPath);
    const originalAppend = fsDefault.appendFileSync;
    let appendCount = 0;

    try {
      fsDefault.appendFileSync = (...args) => {
        appendCount += 1;
        if (appendCount === 2) throw new Error('injected applied-event append failure');
        return originalAppend(...args);
      };
      syncBuiltinESMExports();
      assert.throws(
        () => manager.renameWorkspace(workspace.id, 'alice-renamed', 'root'),
        /was rolled back because audit confirmation failed/,
      );
    } finally {
      fsDefault.appendFileSync = originalAppend;
      syncBuiltinESMExports();
    }

    assert.deepEqual(fs.readFileSync(registryPath), beforeRegistry, 'rollback restores the exact registry snapshot');
    assert.equal(manager.getWorkspace(workspace.id).name, 'alice');
    const events = manager.listAudit();
    assert.deepEqual(
      events.slice(-2).map((event) => event.action),
      ['workspace.rename.intent', 'workspace.rename.rolled-back'],
    );
    assert.equal(events.at(-1)?.detail?.operationId, events.at(-2)?.detail?.operationId);
    assert.equal(events.at(-1)?.detail?.previousStateSha256, events.at(-2)?.detail?.previousStateSha256);
    assert.equal(events.at(-1)?.detail?.nextStateSha256, events.at(-2)?.detail?.nextStateSha256);
    assert.deepEqual(manager.verifyAudit(), { ok: true, checked: events.length });
  } finally {
    await dispose(context);
  }
});

test('registry save failure records failed resolution and removes the temporary snapshot', async () => {
  const context = await makeManagerWithMember();
  const { rootDir, manager, workspace } = context;
  try {
    const registryPath = path.join(rootDir, 'fleet.json');
    const tempPath = `${registryPath}.tmp-${process.pid}`;
    const beforeRegistry = fs.readFileSync(registryPath);
    const originalWrite = fsDefault.writeFileSync;

    try {
      fsDefault.writeFileSync = (file, ...args) => {
        if (String(file) === tempPath) throw new Error('injected fleet registry temp-write failure');
        return originalWrite(file, ...args);
      };
      syncBuiltinESMExports();
      assert.throws(
        () => manager.renameWorkspace(workspace.id, 'alice-renamed', 'root'),
        /injected fleet registry temp-write failure/,
      );
    } finally {
      fsDefault.writeFileSync = originalWrite;
      syncBuiltinESMExports();
    }

    assert.deepEqual(fs.readFileSync(registryPath), beforeRegistry);
    assert.equal(fs.existsSync(tempPath), false, 'failed temp writes leave no stale registry temp file');
    const events = manager.listAudit();
    assert.deepEqual(
      events.slice(-2).map((event) => event.action),
      ['workspace.rename.intent', 'workspace.rename.failed'],
    );
    assert.equal(events.at(-1)?.detail?.operationId, events.at(-2)?.detail?.operationId);
    assert.deepEqual(manager.verifyAudit(), { ok: true, checked: events.length });
  } finally {
    await dispose(context);
  }
});

test('failed rollback leaves the after snapshot applied and records needs-recovery', async () => {
  const context = await makeManagerWithMember();
  const { rootDir, manager, workspace } = context;
  try {
    const registryPath = path.join(rootDir, 'fleet.json');
    const tempPath = `${registryPath}.tmp-${process.pid}`;
    const originalAppend = fsDefault.appendFileSync;
    const originalRename = fsDefault.renameSync;
    let appendCount = 0;
    let registryRenameCount = 0;

    try {
      fsDefault.appendFileSync = (...args) => {
        appendCount += 1;
        if (appendCount === 2) throw new Error('injected applied-event append failure');
        return originalAppend(...args);
      };
      fsDefault.renameSync = (source, destination) => {
        if (String(destination) === registryPath) {
          registryRenameCount += 1;
          if (registryRenameCount === 2) throw new Error('injected rollback rename failure');
        }
        return originalRename(source, destination);
      };
      syncBuiltinESMExports();
      assert.throws(
        () => manager.renameWorkspace(workspace.id, 'alice-renamed', 'root'),
        /manual reconciliation is required/,
      );
    } finally {
      fsDefault.appendFileSync = originalAppend;
      fsDefault.renameSync = originalRename;
      syncBuiltinESMExports();
    }

    assert.equal(manager.getWorkspace(workspace.id).name, 'alice-renamed', 'failed rollback leaves the after snapshot applied');
    assert.equal(fs.existsSync(tempPath), false, 'failed rollback removes its non-authoritative temp snapshot');
    const events = manager.listAudit();
    assert.deepEqual(
      events.slice(-2).map((event) => event.action),
      ['workspace.rename.intent', 'workspace.rename.needs-recovery'],
    );
    const [intent, resolution] = events.slice(-2);
    assert.equal(intent.detail?.operationId, resolution.detail?.operationId);
    assert.equal(intent.detail?.previousStateSha256, resolution.detail?.previousStateSha256);
    assert.equal(intent.detail?.nextStateSha256, resolution.detail?.nextStateSha256);
    assert.deepEqual(manager.verifyAudit(), { ok: true, checked: events.length });
  } finally {
    await dispose(context);
  }
});
