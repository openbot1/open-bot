import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';

import { fakeMachineProfile } from '../packages/core/dist/compute/probe.js';
import { FleetConsole, FleetManager } from '../packages/core/dist/fleet/index.js';

function makeRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-audit-storage-denied-'));
}

async function withUnavailableAuditFile(rootDir, run) {
  const auditPath = path.join(rootDir, 'fleet.jsonl');
  const backupPath = path.join(rootDir, '.fleet.jsonl-storage-denied.backup');
  assert.equal(fs.existsSync(auditPath), true, 'fixture must contain an existing audit chain');
  assert.equal(fs.existsSync(backupPath), false, 'fixture backup path must be unused');
  const original = fs.readFileSync(auditPath);
  fs.renameSync(auditPath, backupPath);
  fs.mkdirSync(auditPath);
  try {
    await run({ auditPath, backupPath, original });
  } finally {
    fs.rmSync(auditPath, { recursive: true, force: true });
    fs.renameSync(backupPath, auditPath);
  }
}

function isAuditStorageReadFailure(error) {
  return error instanceof Error &&
    ['EISDIR', 'EPERM', 'EACCES'].includes(error.code);
}

test('FleetManager rename refuses before registry mutation when the initial requested audit write is unavailable', async () => {
  const rootDir = makeRoot();
  const manager = new FleetManager({
    rootDir,
    probeFn: async () => fakeMachineProfile(),
  });
  try {
    const workspace = await manager.createWorkspace({
      name: 'audit-storage-before-rename',
      osUser: 'audit-storage-before-rename',
    }, 'operator');
    const before = manager.getWorkspace(workspace.id);
    const beforeAuditBytes = fs.readFileSync(path.join(rootDir, 'fleet.jsonl'));
    const lockPath = path.join(rootDir, 'fleet.jsonl.lock');

    await withUnavailableAuditFile(rootDir, async ({ original }) => {
      assert.equal(Buffer.compare(original, beforeAuditBytes), 0);
      assert.throws(
        () => manager.renameWorkspace(workspace.id, 'must-not-apply', 'operator'),
        isAuditStorageReadFailure,
        'the requested audit phase must fail closed before the registry callback runs',
      );
      assert.equal(manager.getWorkspace(workspace.id).name, before.name,
        'a denied initial audit write must leave the workspace registry unchanged');
      assert.equal(fs.existsSync(lockPath), false, 'the failed preflight must release its audit lease');
      assert.equal(fs.existsSync(path.join(rootDir, 'fleet.json')), true,
        'the business registry must remain present');
    });

    assert.equal(Buffer.compare(fs.readFileSync(path.join(rootDir, 'fleet.jsonl')), beforeAuditBytes), 0,
      'the original audit chain must be byte-for-byte preserved');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('FleetConsole addUser leaves the user directory unchanged when the initial requested audit write is unavailable', async () => {
  const rootDir = makeRoot();
  const fleetConsole = new FleetConsole(rootDir);
  const auditPath = path.join(rootDir, 'fleet.jsonl');
  try {
    fleetConsole.addUser({ userId: 'existing-admin', role: 'admin' }, 'operator');
    const beforeUsers = fleetConsole.listUsers();
    const beforeAuditBytes = fs.readFileSync(auditPath);

    await withUnavailableAuditFile(rootDir, async ({ original }) => {
      assert.equal(Buffer.compare(original, beforeAuditBytes), 0);
      assert.throws(
        () => fleetConsole.addUser({ userId: 'must-not-exist', role: 'viewer' }, 'operator'),
        isAuditStorageReadFailure,
        'the initial requested audit write must fail before FleetConsole persists a user',
      );
      assert.deepEqual(fleetConsole.listUsers(), beforeUsers,
        'audit storage denial must not publish the new console user');
      assert.equal(fleetConsole.getUser('must-not-exist'), undefined);
      assert.equal(fs.existsSync(path.join(rootDir, 'fleet.jsonl.lock')), false);
    });

    assert.equal(Buffer.compare(fs.readFileSync(auditPath), beforeAuditBytes), 0,
      'the pre-existing audit chain must be byte-for-byte preserved');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('FleetManager startService does not start a worker when the initial requested audit write is unavailable', async () => {
  const rootDir = makeRoot();
  let spawnCalls = 0;
  const manager = new FleetManager({
    rootDir,
    probeFn: async () => fakeMachineProfile(),
    serviceOptions: {
      spawnFn: () => {
        spawnCalls += 1;
        throw new Error('service worker must not spawn when requested audit persistence fails');
      },
    },
  });
  try {
    const workspace = await manager.createWorkspace({
      name: 'audit-storage-before-start',
      osUser: 'audit-storage-before-start',
    }, 'operator');
    const before = manager.getWorkspace(workspace.id);
    const beforeAuditBytes = fs.readFileSync(path.join(rootDir, 'fleet.jsonl'));
    const lockPath = path.join(rootDir, 'fleet.jsonl.lock');

    await withUnavailableAuditFile(rootDir, async () => {
      await assert.rejects(
        () => manager.startService(workspace.id, 'operator'),
        isAuditStorageReadFailure,
        'an unavailable requested audit phase must refuse service start before spawning a worker',
      );
      assert.equal(manager.getWorkspace(workspace.id).serviceState, before.serviceState,
        'service state in the registry must remain unchanged');
      assert.equal(manager.getStatus(workspace.id).service.state, 'stopped',
        'the process manager must still report no running service');
      assert.equal(spawnCalls, 0, 'the OS worker spawn function must never be reached');
      assert.equal(fs.existsSync(lockPath), false, 'the failed preflight must release its audit lease');
    });

    assert.equal(Buffer.compare(fs.readFileSync(path.join(rootDir, 'fleet.jsonl')), beforeAuditBytes), 0,
      'the original audit chain must be preserved');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('FleetManager removeWorkspace preserves the data root when the initial requested audit write is unavailable', async () => {
  const rootDir = makeRoot();
  const manager = new FleetManager({
    rootDir,
    probeFn: async () => fakeMachineProfile(),
  });
  try {
    const workspace = await manager.createWorkspace({
      name: 'audit-storage-before-delete',
      osUser: 'audit-storage-before-delete',
    }, 'operator');
    manager.writeWorkspaceFile(workspace.id, 'must-survive-audit-denial.txt', 'data must remain available');
    const dataFile = path.join(workspace.rootDir, 'must-survive-audit-denial.txt');
    const registryPath = path.join(rootDir, 'fleet.json');
    const beforeRegistryBytes = fs.readFileSync(registryPath);
    const beforeAuditBytes = fs.readFileSync(path.join(rootDir, 'fleet.jsonl'));
    const lockPath = path.join(rootDir, 'fleet.jsonl.lock');

    await withUnavailableAuditFile(rootDir, async () => {
      assert.throws(
        () => manager.removeWorkspace(workspace.id, 'operator', { deleteData: true }),
        isAuditStorageReadFailure,
        'an unavailable requested audit phase must refuse destructive workspace removal',
      );
      assert.equal(manager.getWorkspace(workspace.id).id, workspace.id,
        'the workspace must remain registered when audit intent cannot be persisted');
      assert.equal(fs.existsSync(workspace.rootDir), true,
        'deleteData must not remove the workspace root before a durable audit request');
      assert.equal(fs.readFileSync(dataFile, 'utf8'), 'data must remain available',
        'existing workspace data must remain readable');
      assert.equal(Buffer.compare(fs.readFileSync(registryPath), beforeRegistryBytes), 0,
        'the registry must remain byte-for-byte unchanged');
      assert.equal(fs.existsSync(lockPath), false, 'the failed preflight must release its audit lease');
    });

    assert.equal(Buffer.compare(fs.readFileSync(path.join(rootDir, 'fleet.jsonl')), beforeAuditBytes), 0,
      'the original audit chain must be byte-for-byte preserved');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('FleetManager createWorkspace does not publish a registry row or orphan data root when the initial requested audit write is unavailable', async () => {
  const rootDir = makeRoot();
  const manager = new FleetManager({
    rootDir,
    probeFn: async () => fakeMachineProfile(),
  });
  try {
    await manager.createWorkspace({
      name: 'audit-storage-existing',
      osUser: 'audit-storage-existing',
    }, 'operator');
    const beforeRows = manager.listWorkspaces();
    const beforeAuditBytes = fs.readFileSync(path.join(rootDir, 'fleet.jsonl'));
    const requestedId = 'audit-storage-create-refused';
    const orphanRoot = path.join(rootDir, 'workspaces', requestedId);

    await withUnavailableAuditFile(rootDir, async () => {
      await assert.rejects(
        () => manager.createWorkspace({
          id: requestedId,
          name: 'must-not-be-created',
          osUser: 'must-not-be-created',
          rootDir: orphanRoot,
        }, 'operator'),
        isAuditStorageReadFailure,
        'an unavailable requested audit event must refuse workspace creation before filesystem publication',
      );
      assert.deepEqual(manager.listWorkspaces(), beforeRows,
        'the registry must not publish the workspace without its durable requested event');
      assert.equal(fs.existsSync(orphanRoot), false,
        'the transaction callback must not create an orphan workspace data root');
      assert.equal(fs.existsSync(path.join(rootDir, 'fleet.jsonl.lock')), false,
        'the failed preflight must release its audit lease');
    });

    assert.equal(Buffer.compare(fs.readFileSync(path.join(rootDir, 'fleet.jsonl')), beforeAuditBytes), 0,
      'the original audit chain must be byte-for-byte preserved');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('FleetManager stop, suspend and restart do not signal or replace a running worker when initial audit storage is unavailable', async () => {
  const rootDir = makeRoot();
  const manager = new FleetManager({
    rootDir,
    probeFn: async () => fakeMachineProfile(),
  });
  try {
    const workspace = await manager.createWorkspace({
      name: 'audit-storage-running-service',
      osUser: 'audit-storage-running-service',
    }, 'operator');
    const started = await manager.startService(workspace.id, 'operator');
    assert.equal(started.service.state, 'running', 'the fixture service must start before audit storage is obstructed');
    assert.ok(typeof started.service.pid === 'number', 'the fixture must expose its real child PID');
    const originalPid = started.service.pid;
    const beforeAuditBytes = fs.readFileSync(path.join(rootDir, 'fleet.jsonl'));
    const beforeWorkspace = manager.getWorkspace(workspace.id);

    await withUnavailableAuditFile(rootDir, async () => {
      await assert.rejects(
        () => manager.stopService(workspace.id, 'operator'),
        isAuditStorageReadFailure,
        'stop must fail before signaling a running child when its requested audit event cannot persist',
      );
      let current = manager.getStatus(workspace.id);
      assert.equal(current.service.state, 'running');
      assert.equal(current.service.pid, originalPid);
      assert.equal(manager.getWorkspace(workspace.id).serviceState, beforeWorkspace.serviceState);

      await assert.rejects(
        () => manager.suspendWorkspace(workspace.id, 'operator'),
        isAuditStorageReadFailure,
        'suspend must fail before stopping a running child when its requested audit event cannot persist',
      );
      current = manager.getStatus(workspace.id);
      assert.equal(current.service.state, 'running');
      assert.equal(current.service.pid, originalPid);
      assert.equal(manager.getWorkspace(workspace.id).status, 'active',
        'workspace status must not be changed to suspended');

      await assert.rejects(
        () => manager.restartService(workspace.id, 'operator'),
        isAuditStorageReadFailure,
        'restart must fail before stopping or replacing the running child when its requested audit event cannot persist',
      );
      current = manager.getStatus(workspace.id);
      assert.equal(current.service.state, 'running');
      assert.equal(current.service.pid, originalPid,
        'the original worker must retain its PID; no replacement may spawn');
      assert.equal(manager.getWorkspace(workspace.id).serviceState, 'running');
      assert.equal(fs.existsSync(path.join(rootDir, 'fleet.jsonl.lock')), false,
        'each failed preflight must release its audit lease');
    });

    assert.equal(Buffer.compare(fs.readFileSync(path.join(rootDir, 'fleet.jsonl')), beforeAuditBytes), 0,
      'the original audit chain must be byte-for-byte preserved');
    const stopped = await manager.stopService(workspace.id, 'operator');
    assert.equal(stopped.service.state, 'stopped', 'service cleanup succeeds after audit storage is restored');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
