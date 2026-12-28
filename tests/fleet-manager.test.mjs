/**
 * Fleet manager tests: end-to-end qua FleetManager với probe giả
 * (máy 8 core / 16GB RAM / 300GB trống) + worker thật.
 */
import test from 'node:test';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fakeMachineProfile } from '../packages/core/dist/compute/probe.js';
import { FleetManager, removeCanonicalFleetWorkspaceRoot } from '../packages/core/dist/fleet/manager.js';
import { saveFleetWorkspaces, withFleetAuditTransactionAsync } from '../packages/core/dist/fleet/index.js';

const GB = 1024 ** 3;

function makeManager(serviceOptions = {}) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-mgr-'));
  const manager = new FleetManager({
    rootDir,
    probeFn: async () => fakeMachineProfile(),
    serviceOptions,
  });
  return { rootDir, manager };
}

test('manager: tạo → start → status → stop → xoá, audit + decision ghi đủ', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const created = await manager.createWorkspace({ name: 'alice', osUser: 'alice' }, 'root');
    assert.equal(created.status, 'active');
    assert.equal(created.isolationLevel, 'directory');
    assert.ok(created.port >= 18000 && created.port <= 18999);
    assert.equal(fs.statSync(created.rootDir).mode & 0o777, 0o700);
    assert.equal(manager.listWorkspaces().length, 1);

    const started = await manager.startService(created.id, 'root');
    assert.equal(started.service.state, 'running');
    assert.ok(typeof started.service.pid === 'number');
    const status = manager.getStatus(created.id);
    assert.equal(status.workspace.serviceState, 'running');
    assert.ok(status.service.uptimeMs !== null && status.service.uptimeMs >= 0);
    assert.equal(status.usage, null); // chưa ghi mẫu mức dùng nào.
    const health = await manager.healthCheck(created.id);
    assert.equal(health.pid, started.service.pid);

    const recorded = manager.recordUsage(created.id);
    assert.ok(recorded !== null);
    assert.equal(recorded.workspaceId, created.id);
    assert.ok(recorded.samples >= 1);
    assert.ok(typeof recorded.diskBytesLatest === 'number' && recorded.diskBytesLatest >= 0);

    const stopped = await manager.stopService(created.id, 'root');
    assert.equal(stopped.service.state, 'stopped');
    manager.removeWorkspace(created.id, 'root');
    assert.equal(manager.listWorkspaces().length, 0);

    assert.deepEqual(manager.verifyAudit(), { ok: true, checked: 8 });
    assert.deepEqual(manager.verifyDecisions(), { ok: true, checked: 2 });
    const auditActions = manager.listAudit().map((e) => e.action);
    assert.deepEqual(auditActions, [
      'workspace.create.requested', 'workspace.create.applied',
      'service.start.requested', 'service.start.applied',
      'service.stop.requested', 'service.stop.applied',
      'workspace.remove.requested', 'workspace.remove.applied',
    ]);
    const decisions = manager.listDecisions();
    assert.deepEqual(decisions.map((d) => d.decision), ['allow', 'allow']);
    assert.equal(decisions[0].action, 'workspace.create');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: a locked supplemental decision log cannot reverse an applied Fleet mutation', async () => {
  const { rootDir, manager } = makeManager();
  const decisionLock = path.join(rootDir, 'decisions.jsonl.lock');
  try {
    // Simulate another decision-log writer. fleet.jsonl is still writable,
    // so the primary requested/applied transaction can complete.
    fs.writeFileSync(decisionLock, JSON.stringify({
      pid: process.pid,
      hostname: os.hostname(),
      token: 'live-decision-log-lock-token-0001',
      acquiredAt: new Date().toISOString(),
    }) + '\n', 'utf8');
    const created = await manager.createWorkspace({ name: 'decision-lock', osUser: 'decision-lock' }, 'root');
    assert.equal(manager.getWorkspace(created.id).id, created.id, 'the workspace create is committed');
    const started = await manager.startService(created.id, 'root');
    assert.equal(started.service.state, 'running', 'the service start is committed despite the optional decision log lock');
    const actions = manager.listAudit().map((event) => event.action);
    assert.deepEqual(actions, [
      'workspace.create.requested',
      'workspace.create.applied',
      'service.start.requested',
      'service.start.applied',
    ]);
    assert.equal(fs.existsSync(path.join(rootDir, 'decisions.jsonl')), false, 'the blocked supplemental log did not append a contradictory denial');
    await manager.stopService(created.id, 'root');
    manager.removeWorkspace(created.id, 'root');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: dead audit lock owner is recovered before registry mutation', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const created = await manager.createWorkspace({ name: 'alice', osUser: 'alice' }, 'root');
    const auditLock = path.join(rootDir, 'fleet.jsonl.lock');
    fs.writeFileSync(auditLock, JSON.stringify({
      pid: 2_147_483_647,
      hostname: os.hostname(),
      token: 'dead-manager-owner-token-0000001',
      acquiredAt: new Date(0).toISOString(),
    }) + '\n', 'utf8');

    const renamed = manager.renameWorkspace(created.id, 'alice-renamed', 'root');
    assert.equal(renamed.name, 'alice-renamed');
    assert.equal(fs.existsSync(auditLock), false, 'dead owner lock is reclaimed before registry state changes');
    assert.equal(manager.getWorkspace(created.id).name, 'alice-renamed');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: deleteData cleanup and registry removal share one audit transaction', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const ws = await manager.createWorkspace({ name: 'cleanup', osUser: 'cleanup' }, 'root');
    assert.equal(fs.existsSync(ws.rootDir), true);
    manager.removeWorkspace(ws.id, 'root', { deleteData: true });
    assert.equal(fs.existsSync(ws.rootDir), false);
    assert.throws(() => manager.getWorkspace(ws.id), /Không có workspace fleet/);
    await assert.rejects(() => manager.startService(ws.id, 'root'), /Không có workspace fleet/);
    const removalEvents = manager.listAudit().slice(-2);
    assert.deepEqual(removalEvents.map((event) => event.action), [
      'workspace.remove.requested',
      'workspace.remove.applied',
    ]);
    assert.equal(removalEvents[0].detail?.deleteData, true);
    assert.equal(removalEvents[0].detail?.transactionId, removalEvents[1].detail?.transactionId);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: removal without deleteData never lets another workspace adopt the retained data root', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const previous = await manager.createWorkspace({ name: 'retained-owner', osUser: 'retained-owner' }, 'root');
    manager.writeWorkspaceFile(previous.id, 'private.txt', 'retained workspace data');
    manager.removeWorkspace(previous.id, 'root');

    const retainedFile = path.join(previous.rootDir, 'private.txt');
    assert.equal(fs.readFileSync(retainedFile, 'utf8'), 'retained workspace data');
    assert.throws(() => manager.getWorkspace(previous.id), /Không có workspace fleet/);

    await assert.rejects(
      () => manager.createWorkspace({
        name: 'new-owner',
        osUser: 'new-owner',
        rootDir: previous.rootDir,
      }, 'root'),
      /already contains data and is not registered; refusing to adopt/,
    );

    assert.equal(fs.readFileSync(retainedFile, 'utf8'), 'retained workspace data', 'a refused adoption must not alter retained files');
    assert.equal(manager.listWorkspaces().length, 0, 'the refused new workspace must not enter the registry');
    assert.deepEqual(manager.verifyAudit().ok, true, 'the failed create must leave the audit chain valid');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: deleteData refuses a legacy registry with overlapping workspace roots', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const parent = await manager.createWorkspace({ name: 'legacy-parent', osUser: 'legacy-parent' }, 'root');
    const nestedRoot = path.join(parent.rootDir, 'legacy-child');
    fs.mkdirSync(nestedRoot, { recursive: true });
    const sentinel = path.join(nestedRoot, 'must-survive.txt');
    fs.writeFileSync(sentinel, 'nested workspace data');

    // Simulate a registry written before createWorkspace began enforcing
    // canonical parent/child and symlink-overlap checks.
    const legacyChild = {
      ...parent,
      id: 'fw-legacy-child',
      name: 'legacy-child',
      osUser: 'legacy-child',
      serviceName: 'open-bot-legacy-child',
      port: parent.port === 18999 ? 18000 : parent.port + 1,
      rootDir: nestedRoot,
    };
    saveFleetWorkspaces(rootDir, [...manager.listWorkspaces(), legacyChild]);

    assert.throws(
      () => manager.removeWorkspace(parent.id, 'root', { deleteData: true }),
      /root overlaps registered workspace "legacy-child"; refusing recursive data deletion/,
    );
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'nested workspace data', 'overlap must not delete another workspace data');
    assert.equal(manager.listWorkspaces().length, 2, 'both registry rows remain available for manual migration');
    assert.equal(manager.getWorkspace(parent.id).status, 'active', 'refused removal must not suspend the parent');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: deleteData removes the canonical target behind a legacy symlink root', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const workspace = await manager.createWorkspace({ name: 'legacy-symlink', osUser: 'legacy-symlink' }, 'root');
    manager.writeWorkspaceFile(workspace.id, 'private.txt', 'workspace data');

    const canonicalRoot = workspace.rootDir;
    const symlinkRoot = path.join(rootDir, 'legacy-workspace-alias');
    // A Windows junction does not require Developer Mode/admin privileges;
    // POSIX runners use a normal directory symlink.
    const symlinkType = process.platform === 'win32' ? 'junction' : 'dir';
    fs.symlinkSync(canonicalRoot, symlinkRoot, symlinkType);
    saveFleetWorkspaces(rootDir, manager.listWorkspaces().map((current) => (
      current.id === workspace.id ? { ...current, rootDir: symlinkRoot } : current
    )));

    assert.equal(fs.readFileSync(path.join(canonicalRoot, 'private.txt'), 'utf8'), 'workspace data');
    manager.removeWorkspace(workspace.id, 'root', { deleteData: true });

    assert.equal(fs.existsSync(canonicalRoot), false, 'recursive cleanup must remove the canonical data root');
    assert.throws(
      () => fs.lstatSync(symlinkRoot),
      (error) => error?.code === 'ENOENT',
      'the legacy symlink entry must not remain dangling',
    );
    assert.equal(manager.listWorkspaces().length, 0, 'the registry row is removed only after canonical cleanup');
    assert.deepEqual(manager.verifyAudit().ok, true, 'canonical symlink cleanup must retain a valid audit chain');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: cleanup quarantines and preserves a regular legacy alias replacement', () => {
  const calls = [];
  const legacyRoot = '/fleet/legacy-alias';
  const quarantineDir = path.join(
    path.dirname(legacyRoot),
    `.fleet-cleanup-${createHash('sha256').update(path.resolve(legacyRoot)).digest('hex').slice(0, 24)}`,
  );
  const quarantineEntry = path.join(quarantineDir, 'alias');
  const fileSystem = {
    lstatSync(target) {
      calls.push(['lstatSync', target]);
      if (target === quarantineDir) throw Object.assign(new Error('missing marker'), { code: 'ENOENT' });
      if (target === legacyRoot) return { isSymbolicLink: () => false };
      if (target === quarantineEntry) return { isSymbolicLink: () => false };
      throw Object.assign(new Error('unexpected path'), { code: 'ENOENT' });
    },
    rmSync(target, options) {
      calls.push(['rmSync', target, options]);
    },
    mkdirSync(target, options) {
      calls.push(['mkdirSync', target, options]);
    },
    renameSync(source, destination) {
      calls.push(['renameSync', source, destination]);
    },
    rmdirSync(target) {
      calls.push(['rmdirSync', target]);
    },
    unlinkSync(target) {
      calls.push(['unlinkSync', target]);
    },
    existsSync(target) {
      calls.push(['existsSync', target]);
      return false;
    },
  };

  assert.throws(
    () => removeCanonicalFleetWorkspaceRoot('/fleet/workspaces/canonical', legacyRoot, 'linux', fileSystem),
    /Legacy workspace path was not a symlink\/junction; preserved at/,
  );
  assert.deepEqual(
    calls.map(([operation]) => operation),
    ['lstatSync', 'rmSync', 'lstatSync', 'mkdirSync', 'renameSync', 'lstatSync'],
    'a regular replacement is retained inside the stable quarantine marker; cleanup never unlinks/rmdirs it',
  );
});

test('manager: cleanup refuses a new legacy path recreated after alias quarantine', () => {
  const calls = [];
  const legacyRoot = '/fleet/legacy-alias';
  const quarantineDir = path.join(
    path.dirname(legacyRoot),
    `.fleet-cleanup-${createHash('sha256').update(path.resolve(legacyRoot)).digest('hex').slice(0, 24)}`,
  );
  const quarantineEntry = path.join(quarantineDir, 'alias');
  const fileSystem = {
    lstatSync(target) {
      calls.push(['lstatSync', target]);
      if (target === quarantineDir) throw Object.assign(new Error('missing marker'), { code: 'ENOENT' });
      if (target === legacyRoot) return { isSymbolicLink: () => false };
      if (target === quarantineEntry) return { isSymbolicLink: () => true };
      throw Object.assign(new Error('unexpected path'), { code: 'ENOENT' });
    },
    rmSync(target, options) {
      calls.push(['rmSync', target, options]);
    },
    mkdirSync(target, options) {
      calls.push(['mkdirSync', target, options]);
    },
    renameSync(source, destination) {
      calls.push(['renameSync', source, destination]);
    },
    rmdirSync(target) {
      calls.push(['rmdirSync', target]);
    },
    unlinkSync(target) {
      calls.push(['unlinkSync', target]);
    },
    existsSync(target) {
      calls.push(['existsSync', target]);
      return false;
    },
  };

  // lstat of the legacyRoot is called once before rename and again afterwards.
  let legacyLookups = 0;
  const originalLstat = fileSystem.lstatSync;
  fileSystem.lstatSync = (target) => {
    if (target === legacyRoot) {
      legacyLookups += 1;
      if (legacyLookups === 2) {
        calls.push(['lstatSync', target]);
        return { isSymbolicLink: () => false };
      }
    }
    return originalLstat(target);
  };

  assert.throws(
    () => removeCanonicalFleetWorkspaceRoot('/fleet/workspaces/canonical', legacyRoot, 'linux', fileSystem),
    /Legacy workspace path was recreated during cleanup; refusing to release its suspended registry row/,
  );
  assert.deepEqual(
    calls.map(([operation]) => operation),
    ['lstatSync', 'rmSync', 'lstatSync', 'mkdirSync', 'renameSync', 'lstatSync', 'unlinkSync', 'rmdirSync', 'lstatSync'],
    'a new path at the legacy alias is detected after removing only the quarantined symlink',
  );
});

test('manager: an existing cleanup quarantine blocks retry before canonical deletion', () => {
  const calls = [];
  const legacyRoot = '/fleet/legacy-alias';
  const quarantineDir = path.join(
    path.dirname(legacyRoot),
    `.fleet-cleanup-${createHash('sha256').update(path.resolve(legacyRoot)).digest('hex').slice(0, 24)}`,
  );
  const fileSystem = {
    lstatSync(target) {
      calls.push(['lstatSync', target]);
      return { isSymbolicLink: () => false };
    },
    rmSync(target, options) {
      calls.push(['rmSync', target, options]);
    },
    mkdirSync(target, options) {
      calls.push(['mkdirSync', target, options]);
    },
    renameSync(source, destination) {
      calls.push(['renameSync', source, destination]);
    },
    rmdirSync(target) {
      calls.push(['rmdirSync', target]);
    },
    unlinkSync(target) {
      calls.push(['unlinkSync', target]);
    },
    existsSync(target) {
      calls.push(['existsSync', target]);
      return false;
    },
  };

  assert.throws(
    () => removeCanonicalFleetWorkspaceRoot('/fleet/workspaces/canonical', legacyRoot, 'linux', fileSystem),
    /A prior Fleet cleanup quarantine remains/,
  );
  assert.deepEqual(
    calls.map(([operation]) => operation),
    ['lstatSync'],
    'an interrupted quarantine is detected before the canonical data root is touched',
  );
});

test('manager: existing real quarantine marker preserves canonical data on retry', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-quarantine-retry-'));
  const canonicalRoot = path.join(root, 'workspaces', 'workspace-1');
  const legacyRoot = path.join(root, 'legacy-alias');
  const quarantineDir = path.join(
    path.dirname(legacyRoot),
    `.fleet-cleanup-${createHash('sha256').update(path.resolve(legacyRoot)).digest('hex').slice(0, 24)}`,
  );
  try {
    fs.mkdirSync(canonicalRoot, { recursive: true });
    fs.writeFileSync(path.join(canonicalRoot, 'private.txt'), 'keep until operator recovery');
    fs.mkdirSync(quarantineDir);
    fs.writeFileSync(path.join(quarantineDir, 'alias'), 'operator recovery marker');

    assert.throws(
      () => removeCanonicalFleetWorkspaceRoot(canonicalRoot, legacyRoot),
      /A prior Fleet cleanup quarantine remains/,
    );
    assert.equal(
      fs.readFileSync(path.join(canonicalRoot, 'private.txt'), 'utf8'),
      'keep until operator recovery',
      'retry must stop before deleting the canonical workspace data root',
    );
    assert.equal(
      fs.readFileSync(path.join(quarantineDir, 'alias'), 'utf8'),
      'operator recovery marker',
      'the prior quarantine artifact must remain available for manual recovery',
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('manager source keeps deleteData suspended and inside the same registry-removal lease', () => {
  const source = fs.readFileSync(new URL('../packages/core/src/fleet/manager.ts', import.meta.url), 'utf8');
  const start = source.indexOf('  removeWorkspace(id: string');
  const end = source.indexOf('\n  /** Tạm dừng workspace', start);
  assert.ok(start >= 0 && end > start, 'removeWorkspace source must be locatable');
  const method = source.slice(start, end);
  assert.equal(
    (method.split('withFleetAuditTransaction(').length - 1),
    1,
    'registry removal and data cleanup must share exactly one audit lock/transaction',
  );
  const suspend = method.indexOf("setFleetWorkspaceStatus(this.listWorkspaces(), id, 'suspended')");
  const cleanup = method.indexOf('removeCanonicalFleetWorkspaceRoot(removalRoot, latest.rootDir)');
  const remove = method.indexOf('removeFleetWorkspace(this.listWorkspaces(), id)');
  assert.ok(suspend >= 0 && suspend < cleanup, 'the registry must become unavailable before data cleanup');
  assert.ok(cleanup > suspend && cleanup < remove, 'canonical cleanup must complete before releasing its registry ID');
  assert.match(method, /data cleanup failed; its registry entry remains suspended for manual recovery/);

  const helperStart = source.indexOf('export function removeCanonicalFleetWorkspaceRoot(');
  const helperEnd = source.indexOf('\nexport class FleetManager', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart, 'canonical cleanup helper must be locatable');
  const cleanupHelper = source.slice(helperStart, helperEnd);
  const quarantineMarkerCheck = cleanupHelper.indexOf('fileSystem.lstatSync(quarantineDir)');
  const canonicalDelete = cleanupHelper.indexOf('fileSystem.rmSync(canonicalRoot');
  assert.ok(quarantineMarkerCheck >= 0 && quarantineMarkerCheck < canonicalDelete, 'an interrupted quarantine must block retry before canonical deletion');
  assert.match(cleanupHelper, /fileSystem\.mkdirSync\(quarantineDir/, 'a stable no-overwrite quarantine marker must be reserved');
  assert.match(cleanupHelper, /fileSystem\.renameSync\(legacyRoot, quarantineEntry\)/, 'the legacy entry must be atomically moved inside the reserved quarantine directory');
  assert.match(cleanupHelper, /fileSystem\.lstatSync\(quarantineEntry\)/, 'only the quarantined entry is inspected before deletion');
  assert.match(cleanupHelper, /if \(!aliasEntry\.isSymbolicLink\(\)\)/, 'a quarantined non-symlink alias must fail closed and be preserved');
  assert.match(cleanupHelper, /platform === 'win32'\) fileSystem\.rmdirSync\(quarantineEntry\)/, 'Windows directory junctions must be removed with rmdir');
  assert.match(cleanupHelper, /else fileSystem\.unlinkSync\(quarantineEntry\)/, 'POSIX directory symlinks must be unlinked without following the target');
  assert.match(cleanupHelper, /fileSystem\.rmdirSync\(quarantineDir\)/, 'the stable marker is removed only after the quarantined alias is removed');
  assert.match(cleanupHelper, /fileSystem\.lstatSync\(legacyRoot\)/, 'a newly recreated legacy path must be detected after quarantine cleanup');
  assert.match(cleanupHelper, /A prior Fleet cleanup quarantine remains/, 'a quarantine left by a crash must require manual recovery');
  assert.match(cleanupHelper, /Legacy workspace path was recreated during cleanup/);
  assert.match(cleanupHelper, /fileSystem\.existsSync\(canonicalRoot\)/, 'the canonical root must be confirmed absent before releasing its registry ID');
  assert.equal(method.includes('workspace.data-remove'), false, 'no second cleanup transaction may create a reuse window');
});

test('manager: hết RAM → tạo workspace throw + ghi decision deny, không tạo gì', async () => {
  const { rootDir, manager } = makeManager();
  try {
    await assert.rejects(
      () => manager.createWorkspace({ name: 'huge', osUser: 'huge', ramBytes: 12 * GB }, 'root'),
      /Không tạo được workspace/,
    );
    assert.equal(manager.listWorkspaces().length, 0);
    assert.deepEqual(manager.verifyAudit(), { ok: true, checked: 0 });
    const decisions = manager.listDecisions();
    assert.equal(decisions.length, 1);
    assert.equal(decisions[0].decision, 'deny');
    assert.match(decisions[0].detail.reason ?? '', /MB RAM/);
    assert.equal(decisions[0].action, 'workspace.create');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: xoá workspace khi service đang chạy → throw; suspend serializes service stop and status', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const created = await manager.createWorkspace({ name: 'alice', osUser: 'alice' }, 'root');
    await manager.startService(created.id, 'root');
    assert.throws(() => manager.removeWorkspace(created.id, 'root'), /đang chạy/);

    const beforeSuspend = manager.listAudit().length;
    const [suspendResult] = await Promise.all([
      manager.suspendWorkspace(created.id, 'root'),
      manager.startService(created.id, 'root').then(() => null, () => null),
    ]);
    assert.equal(suspendResult.status, 'suspended');
    assert.equal(manager.getStatus(created.id).service.state, 'stopped');
    const concurrentAudit = manager.listAudit().slice(beforeSuspend);
    assert.deepEqual(
      concurrentAudit.map((event) => event.action),
      [
        'workspace.suspend.requested',
        'workspace.suspend.applied',
        'service.start.requested',
        'service.start.failed',
      ],
      'suspend is one transaction; the concurrent start is separately recorded as refused',
    );
    const suspendEvents = concurrentAudit.filter((event) => event.action.startsWith('workspace.suspend.'));
    const startEvents = concurrentAudit.filter((event) => event.action.startsWith('service.start.'));
    assert.equal(suspendEvents[0].detail?.transactionId, suspendEvents[1].detail?.transactionId);
    assert.equal(startEvents[0].detail?.transactionId, startEvents[1].detail?.transactionId);
    assert.notEqual(suspendEvents[0].detail?.transactionId, startEvents[0].detail?.transactionId);
    await assert.rejects(() => manager.startService(created.id, 'root'), /đang tạm dừng/);
    await assert.rejects(() => manager.restartService(created.id, 'root'), /suspended; service restart was refused/);
    assert.equal(manager.getStatus(created.id).service.state, 'stopped', 'restart must not bypass suspended status');
    const activated = manager.activateWorkspace(created.id, 'root');
    assert.equal(activated.status, 'active');
    await manager.startService(created.id, 'root');
    await manager.stopService(created.id, 'root');
    manager.removeWorkspace(created.id, 'root', { deleteData: true });
    assert.equal(fs.existsSync(created.rootDir), false);
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: persisted service PID blocks workspace removal without a local child handle', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const created = await manager.createWorkspace({ name: 'persisted-pid', osUser: 'persisted-pid' }, 'root');
    saveFleetWorkspaces(rootDir, manager.listWorkspaces().map((workspace) => (
      workspace.id === created.id
        ? { ...workspace, serviceState: 'starting', pid: process.pid }
        : workspace
    )));
    const status = manager.getStatus(created.id);
    assert.equal(status.service.state, 'starting');
    assert.equal(status.service.pid, process.pid, 'a different manager must expose the persisted startup PID');
    await assert.rejects(
      () => manager.startService(created.id, 'root'),
      /already has a live service PID/,
      'a second manager must not spawn a duplicate while another process is starting',
    );
    assert.throws(() => manager.removeWorkspace(created.id, 'root'), /chưa xác nhận dừng/);
    assert.equal(manager.listWorkspaces().length, 1, 'the registry row must remain until stop is confirmed');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: thành viên add/remove/set-role, trùng user throw', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const created = await manager.createWorkspace({ name: 'alice', osUser: 'alice' }, 'root');
    const withMember = manager.addMember(created.id, { userId: 'bob', role: 'member' }, 'root');
    assert.equal(withMember.members.length, 1);
    assert.equal(withMember.members[0].addedBy, 'root');
    assert.throws(() => manager.addMember(created.id, { userId: 'bob', role: 'member' }, 'root'), /đã là thành viên/);
    assert.throws(() => manager.addMember(created.id, { userId: 'carol', role: 'superuser' }, 'root'), /role phải là/);
    const promoted = manager.setMemberRole(created.id, 'bob', 'admin', 'root');
    assert.equal(promoted.members[0].role, 'admin');
    assert.throws(() => manager.setMemberRole(created.id, 'nobody', 'admin', 'root'), /không phải thành viên/);
    const removed = manager.removeMember(created.id, 'bob', 'root');
    assert.equal(removed.members.length, 0);
    assert.throws(() => manager.removeMember(created.id, 'bob', 'root'), /không phải thành viên/);
    assert.throws(() => manager.renameWorkspace(created.id, '   ', 'root'), /không được rỗng/);
    const renamed = manager.renameWorkspace(created.id, 'alice-2', 'root');
    assert.equal(renamed.name, 'alice-2');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: đọc chéo file giữa 2 workspace bị chặn + ghi audit file.read-denied', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const alice = await manager.createWorkspace({ name: 'alice', osUser: 'alice' }, 'root');
    const bob = await manager.createWorkspace({ name: 'bob', osUser: 'bob' }, 'root');
    manager.writeWorkspaceFile(alice.id, 'secret.txt', 'bí mật của alice', 'root');
    manager.writeWorkspaceFile(bob.id, 'secret.txt', 'bí mật của bob', 'root');
    assert.equal(manager.readWorkspaceFile(alice.id, 'secret.txt'), 'bí mật của alice');
    assert.throws(() => manager.readWorkspaceFile(alice.id, '../fw-bob/secret.txt'), /nằm ngoài workspace/);
    // Đọc chéo bằng đường dẫn tuyệt đối của workspace khác cũng bị chặn.
    assert.throws(() => manager.readWorkspaceFile(alice.id, bob.rootDir), /tương đối|nằm ngoài workspace/);
    const denied = manager.listAudit({ action: 'file.read-denied' });
    assert.ok(denied.length >= 2);
    assert.equal(denied[0].target, `workspace:${alice.id}`);
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: hai workspace chạy song song trên 2 port khác nhau', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const alice = await manager.createWorkspace({ name: 'alice', osUser: 'alice' }, 'root');
    const bob = await manager.createWorkspace({ name: 'bob', osUser: 'bob' }, 'root');
    assert.notEqual(alice.port, bob.port);
    const a = await manager.startService(alice.id, 'root');
    const b = await manager.startService(bob.id, 'root');
    assert.equal(a.service.state, 'running');
    assert.equal(b.service.state, 'running');
    assert.notEqual(a.service.pid, b.service.pid);
    const fleet = manager.listFleet();
    assert.equal(fleet.length, 2);
    assert.ok(fleet.every((s) => s.service.state === 'running'));
    await manager.stopService(alice.id, 'root');
    await manager.stopService(bob.id, 'root');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: startup PID is durable and visible before /health becomes ready', async () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-starting-registry-'));
  const workerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-delayed-health-'));
  const workerPath = path.join(workerDir, 'delayed-health-worker.mjs');
  fs.writeFileSync(
    workerPath,
    `import http from 'node:http';
const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: true, uptimeMs: 1, pid: process.pid }));
});
setTimeout(() => server.listen(Number(process.argv[3]), '127.0.0.1'), 700);
`,
    'utf8',
  );
  const managerA = new FleetManager({
    rootDir,
    probeFn: async () => fakeMachineProfile(),
    serviceOptions: { workerPath, readyTimeoutMs: 5000 },
  });
  const managerB = new FleetManager({
    rootDir,
    probeFn: async () => fakeMachineProfile(),
    serviceOptions: { workerPath, readyTimeoutMs: 5000 },
  });
  try {
    const created = await managerA.createWorkspace({ name: 'delayed-health', osUser: 'delayed-health' }, 'root');
    const starting = managerA.startService(created.id, 'root');

    let observed;
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline) {
      const row = managerB.getWorkspace(created.id);
      if (row.serviceState === 'starting' && typeof row.pid === 'number' && row.pid > 0) {
        observed = row;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    assert.ok(observed, 'the spawned PID must be persisted before /health succeeds');
    const remoteStatus = managerB.getStatus(created.id);
    assert.equal(remoteStatus.service.state, 'starting');
    assert.equal(remoteStatus.service.pid, observed.pid);
    await assert.rejects(
      () => managerB.startService(created.id, 'root'),
      /already has a live service PID/,
      'the second manager waits for the write lock, then refuses the already-running PID',
    );

    const started = await starting;
    assert.equal(started.service.state, 'running');
    assert.equal(started.service.pid, observed.pid);
    await managerB.stopService(created.id, 'root');
    assert.equal(managerB.getStatus(created.id).service.state, 'stopped');
  } finally {
    await managerA.dispose();
    await managerB.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
    fs.rmSync(workerDir, { recursive: true, force: true });
  }
});

test('manager: a local child cannot overwrite a persisted cross-process stop intent', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const created = await manager.createWorkspace({ name: 'stop-intent', osUser: 'stop-intent' }, 'root');
    const started = await manager.startService(created.id, 'root');
    assert.equal(started.service.state, 'running');
    assert.ok(typeof started.service.pid === 'number');

    saveFleetWorkspaces(rootDir, manager.listWorkspaces().map((workspace) => (
      workspace.id === created.id
        ? { ...workspace, serviceState: 'error', pid: started.service.pid, lastError: 'cross-process stop requested' }
        : workspace
    )));
    assert.equal(manager.getStatus(created.id).service.state, 'error', 'local memory must not override the shared stop intent');
    await assert.rejects(
      () => manager.startService(created.id, 'root'),
      /not the registry's confirmed running owner/,
      'the local owner must not turn a stop-pending child back into running',
    );
    assert.equal(manager.getWorkspace(created.id).serviceState, 'error');
    const stopped = await manager.stopService(created.id, 'root');
    assert.equal(stopped.service.state, 'stopped');
    assert.equal(manager.getWorkspace(created.id).pid, undefined);
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: manager khác process dừng được service theo pid đã lưu (stopByPid)', async () => {
  const { rootDir, manager } = makeManager();
  const managerB = new FleetManager({ rootDir, probeFn: async () => fakeMachineProfile() });
  try {
    const created = await manager.createWorkspace({ name: 'alice', osUser: 'alice' }, 'root');
    const started = await manager.startService(created.id, 'root');
    const pid = started.service.pid;
    assert.ok(typeof pid === 'number' && pid > 0);
    // Manager B không có handle của child — vẫn dừng được nhờ pid trong registry.
    const stopped = await managerB.stopService(created.id, 'root');
    assert.equal(stopped.service.state, 'stopped');
    assert.equal(managerB.getStatus(created.id).service.state, 'stopped');
    // Allow the owning manager's automatic-restart backoff to elapse. Its
    // restart guard must observe the persisted stop request and not respawn.
    await new Promise((resolve) => setTimeout(resolve, 800));
    assert.equal(manager.getStatus(created.id).service.state, 'stopped');
    // PID thật đã chết and no replacement was spawned by manager A.
    assert.throws(() => process.kill(pid, 0));
    // Restart từ manager B cũng chạy được.
    const restarted = await managerB.restartService(created.id, 'root');
    assert.equal(restarted.service.state, 'running');
    assert.notEqual(restarted.service.pid, pid);
    await managerB.stopService(created.id, 'root');
  } finally {
    await manager.dispose();
    await managerB.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: getStatus khi pid đã lưu chết → báo stopped (không báo chạy ảo)', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const created = await manager.createWorkspace({ name: 'alice', osUser: 'alice' }, 'root');
    await manager.startService(created.id, 'root');
    await manager.stopService(created.id, 'root');
    // Giả lập registry ghi 'running' với pid đã chết (app crash giữa chừng).
    const list = manager.listWorkspaces();
    const { saveFleetWorkspaces } = await import('../packages/core/dist/fleet/registry.js');
    saveFleetWorkspaces(
      rootDir,
      list.map((w) => (w.id === created.id ? { ...w, serviceState: 'running', pid: 999999 } : w)),
    );
    const status = manager.getStatus(created.id);
    assert.equal(status.service.state, 'stopped');
    assert.equal(status.service.pid, undefined);
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});


test('manager: EPERM while probing a persisted PID blocks duplicate service start', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const created = await manager.createWorkspace({ name: 'permission-probe', osUser: 'permission-probe' }, 'root');
    saveFleetWorkspaces(
      rootDir,
      manager.listWorkspaces().map((workspace) => (
        workspace.id === created.id
          ? { ...workspace, serviceState: 'starting', pid: process.pid }
          : workspace
      )),
    );
    const originalKill = process.kill;
    process.kill = function (pid, signal) {
      if (pid === process.pid && signal === 0) {
        const error = new Error('permission denied');
        error.code = 'EPERM';
        throw error;
      }
      return originalKill.call(process, pid, signal);
    };
    try {
      await assert.rejects(
        () => manager.startService(created.id, 'root'),
        /already has a live service PID/,
        'EPERM must not permit a duplicate worker to start',
      );
      assert.equal(manager.getStatus(created.id).service.pid, process.pid);
    } finally {
      process.kill = originalKill;
    }
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});


test('manager: held audit lock and failed audit intent leave registry and service unchanged', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const created = await manager.createWorkspace({ name: 'audit-lock-guard', osUser: 'audit-lock-guard' }, 'root');
    const lockPath = path.join(rootDir, 'fleet.jsonl.lock');
    fs.writeFileSync(lockPath, JSON.stringify({
      pid: process.pid,
      hostname: os.hostname(),
      token: 'manager-held-audit-lock-token-01',
      acquiredAt: new Date().toISOString(),
    }) + '\n', 'utf8');

    assert.throws(
      () => manager.renameWorkspace(created.id, 'must-not-rename', 'root'),
      /already held by an async mutation in this process/,
    );
    assert.equal(manager.getWorkspace(created.id).name, 'audit-lock-guard');

    fs.unlinkSync(lockPath);
    fs.writeFileSync(path.join(rootDir, 'fleet.jsonl'), '{invalid-json}\n', 'utf8');
    await assert.rejects(
      () => manager.startService(created.id, 'root'),
      /fleet.jsonl hỏng ở dòng 1/,
    );
    const after = manager.getStatus(created.id);
    assert.equal(after.workspace.serviceState, 'stopped');
    assert.equal(after.service.state, 'stopped', 'service spawn must not happen before the requested audit event is durable');
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});


test('manager: service start waits for audit lock before touching registry or process', async () => {
  const { rootDir, manager } = makeManager();
  let releaseHolder;
  let signalHolderReady;
  let holderPromise;
  let startPromise;
  const holderReady = new Promise((resolve) => { signalHolderReady = resolve; });
  const holdRelease = new Promise((resolve) => { releaseHolder = resolve; });

  try {
    const created = await manager.createWorkspace({ name: 'audit-start-serialization', osUser: 'audit-start-serialization' }, 'root');
    const auditPath = path.join(rootDir, 'fleet.jsonl');
    const lockPath = path.join(rootDir, 'fleet.jsonl.lock');

    holderPromise = withFleetAuditTransactionAsync(rootDir, {
      actor: 'test-lock-holder',
      action: 'test.lock-holder',
      target: `workspace:${created.id}`,
    }, async () => {
      signalHolderReady();
      await holdRelease;
    });
    await holderReady;
    assert.equal(fs.existsSync(lockPath), true, 'the holder must own the real Fleet audit lock');

    const auditBeforeStart = fs.readFileSync(auditPath, 'utf8');
    startPromise = manager.startService(created.id, 'root');
    await new Promise((resolve) => setTimeout(resolve, 150));

    const unchanged = manager.getWorkspace(created.id);
    assert.equal(unchanged.serviceState, 'stopped', 'the service registry must remain stopped while audit intent is blocked');
    assert.equal(unchanged.pid, undefined, 'no worker PID may be published before the audit lock is acquired');
    assert.equal(fs.readFileSync(auditPath, 'utf8'), auditBeforeStart, 'no service intent or result may be appended while another transaction owns the lock');
    assert.equal(fs.existsSync(lockPath), true, 'the original lock owner must retain its lease');

    releaseHolder();
    await holderPromise;
    const started = await startPromise;
    assert.equal(started.service.state, 'running', 'the queued lifecycle operation proceeds only after it can own the audit lock');
    assert.equal(manager.getWorkspace(created.id).serviceState, 'running');

    const lifecycle = manager.listAudit().filter((event) =>
      event.action === 'service.start.requested' || event.action === 'service.start.applied',
    );
    assert.deepEqual(lifecycle.map((event) => event.action), [
      'service.start.requested',
      'service.start.applied',
    ]);
    assert.equal(lifecycle[0].detail?.phase, 'requested');
    assert.equal(lifecycle[1].detail?.phase, 'applied');
    assert.equal(lifecycle[0].detail?.transactionId, lifecycle[1].detail?.transactionId);
  } finally {
    releaseHolder?.();
    await Promise.allSettled([holderPromise, startPromise].filter(Boolean));
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});


test('manager: an auto-restart cannot spawn after a cross-process stop wins the audit lock', async () => {
  let spawnAttempts = 0;
  const { rootDir, manager } = makeManager({
    spawnFn: (command, args, options) => {
      spawnAttempts += 1;
      return spawn(command, args, options);
    },
  });
  let announceLock;
  const lockAcquired = new Promise((resolve) => { announceLock = resolve; });
  let releaseLock;
  const waitForRelease = new Promise((resolve) => { releaseLock = resolve; });
  let lockTransaction;

  try {
    const created = await manager.createWorkspace({ name: 'auto-restart-lock-race', osUser: 'root' }, 'root');
    const started = await manager.startService(created.id, 'root');
    assert.equal(started.service.state, 'running');
    assert.equal(spawnAttempts, 1, 'the initial service is the only process before the failure');

    // Hold the same cross-process audit lock a stop operation must acquire.
    // The old worker is killed while the registry still records it as owner;
    // auto-restart observes that owner, but must wait for the lock before
    // spawning a replacement.
    lockTransaction = withFleetAuditTransactionAsync(rootDir, {
      actor: 'operator',
      action: 'service.stop',
      target: `workspace:${created.id}`,
      detail: { stopIntent: 'cross-process race regression' },
    }, async () => {
      announceLock();
      await waitForRelease;
      saveFleetWorkspaces(rootDir, manager.listWorkspaces().map((workspace) => (
        workspace.id === created.id
          ? {
              ...workspace,
              serviceState: 'error',
              lastError: 'cross-process stop requested',
            }
          : workspace
      )));
    });
    await lockAcquired;
    process.kill(started.service.pid, 'SIGKILL');

    const exitDeadline = Date.now() + 5000;
    while (manager.getStatus(created.id).service.state !== 'error' && Date.now() < exitDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(manager.getStatus(created.id).service.state, 'error', 'the original child must exit before restart arbitration');
    await new Promise((resolve) => setTimeout(resolve, 900));
    assert.equal(
      spawnAttempts,
      1,
      'automatic replacement spawn must wait for the audit lock instead of briefly starting after stop intent',
    );

    releaseLock();
    await lockTransaction;
    await new Promise((resolve) => setTimeout(resolve, 900));
    assert.equal(spawnAttempts, 1, 'after stop commits, the lock owner recheck must refuse a replacement worker');
    assert.equal(manager.getWorkspace(created.id).serviceState, 'error');
    assert.equal(manager.getStatus(created.id).service.state, 'error');
    assert.ok(
      manager.listAudit().some((event) =>
        event.action === 'service.auto-restart.failed' &&
        event.target === `workspace:${created.id}`,
      ),
      'the cancelled auto-restart must have a durable failed audit phase',
    );
  } finally {
    releaseLock();
    if (lockTransaction) await lockTransaction.catch(() => undefined);
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager: independent processes serialize Fleet registry mutations and preserve audit hash chain', async () => {
  const { rootDir, manager } = makeManager();
  const coordinationDir = path.join(rootDir, 'multi-process-coordination');
  const startFile = path.join(coordinationDir, 'start');
  const managerModuleUrl = new URL('../packages/core/dist/fleet/manager.js', import.meta.url).href;
  const names = ['writer-alpha', 'writer-bravo', 'writer-charlie', 'writer-delta'];
  const children = [];

  try {
    const created = await manager.createWorkspace({ name: 'multi-process-audit', osUser: 'multi-process-audit' }, 'root');
    fs.mkdirSync(coordinationDir, { recursive: true });

    const childSource = `
      import { FleetManager } from ${JSON.stringify(managerModuleUrl)};
      import { existsSync, writeFileSync } from 'node:fs';
      const [rootDir, workspaceId, name, actor, readyFile, startFile] = process.argv.slice(1);
      writeFileSync(readyFile, 'ready');
      const deadline = Date.now() + 15000;
      while (!existsSync(startFile)) {
        if (Date.now() >= deadline) throw new Error('parent did not release the multi-process start barrier');
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const manager = new FleetManager({ rootDir });
      const renamed = manager.renameWorkspace(workspaceId, name, actor);
      process.stdout.write(renamed.name);
    `;

    for (let index = 0; index < names.length; index += 1) {
      const readyFile = path.join(coordinationDir, `ready-${index}`);
      const child = spawn(process.execPath, [
        '--input-type=module',
        '-e',
        childSource,
        rootDir,
        created.id,
        names[index],
        `independent-writer-${index}`,
        readyFile,
        startFile,
      ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      const done = new Promise((resolve) => {
        child.once('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
        child.once('error', (error) => resolve({ code: null, signal: null, stdout, stderr: String(error) }));
      });
      children.push({ child, readyFile, done });
    }

    const readyDeadline = Date.now() + 15000;
    while (!children.every(({ readyFile }) => fs.existsSync(readyFile)) && Date.now() < readyDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.ok(
      children.every(({ readyFile }) => fs.existsSync(readyFile)),
      'all independent FleetManager processes must reach the barrier before any registry mutation begins',
    );

    fs.writeFileSync(startFile, 'go');
    const results = await Promise.all(children.map(({ done }) => done));
    assert.ok(
      results.every((result) => result.code === 0),
      `all independent writers must exit successfully: ${JSON.stringify(results)}`,
    );
    assert.ok(names.includes(manager.getWorkspace(created.id).name), 'the final registry snapshot must be one complete writer result');

    const mutationEvents = manager.listAudit().filter((event) =>
      event.action === 'workspace.rename.requested' || event.action === 'workspace.rename.applied',
    );
    const requested = mutationEvents.filter((event) => event.action === 'workspace.rename.requested');
    const applied = mutationEvents.filter((event) => event.action === 'workspace.rename.applied');
    assert.equal(requested.length, names.length);
    assert.equal(applied.length, names.length);
    const appliedByTransaction = new Map(applied.map((event) => [event.detail?.transactionId, event]));
    for (const intent of requested) {
      const resolution = appliedByTransaction.get(intent.detail?.transactionId);
      assert.ok(resolution, 'every durable registry intent must have its own applied resolution');
      assert.equal(resolution.seq, intent.seq + 1, 'each transaction pair must remain contiguous under the shared lock');
    }
    assert.deepEqual(manager.verifyAudit().ok, true, 'the complete cross-process hash chain must verify');
  } finally {
    fs.writeFileSync(startFile, 'release');
    for (const { child } of children) {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    }
    await Promise.allSettled(children.map(({ done }) => done));
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});


test('manager: rejects overlapping or symlink-aliased workspace roots', async () => {
  const { rootDir, manager } = makeManager();
  try {
    const first = await manager.createWorkspace({ name: 'root-owner', osUser: 'root-owner' }, 'root');
    const sharedParent = path.join(rootDir, 'workspaces');

    await assert.rejects(
      () => manager.createWorkspace({
        name: 'parent-root',
        osUser: 'parent-root',
        rootDir: sharedParent,
      }, 'root'),
      /Workspace root overlaps an existing workspace root/,
      'a workspace root may not be an ancestor of another workspace root',
    );
    assert.equal(manager.listWorkspaces().length, 1, 'parent-root must not enter the registry');

    if (process.platform !== 'win32') {
      const alias = path.join(sharedParent, 'alias-to-root-owner');
      fs.symlinkSync(first.rootDir, alias, 'dir');
      await assert.rejects(
        () => manager.createWorkspace({
          name: 'symlink-alias',
          osUser: 'symlink-alias',
          rootDir: alias,
        }, 'root'),
        /Workspace root overlaps an existing workspace root/,
        'a symlink alias must resolve to the already-owned canonical root',
      );
      assert.equal(manager.listWorkspaces().length, 1, 'symlink-alias must not enter the registry');
    }

    assert.deepEqual(manager.verifyAudit(), { ok: true, checked: process.platform === 'win32' ? 4 : 6 });
  } finally {
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});


test('manager: deleteData waits for in-flight workspace file writes', async () => {
  const { rootDir, manager } = makeManager();
  let child;
  try {
    const workspace = await manager.createWorkspace({ name: 'remove-race', osUser: 'remove-race' }, 'root');
    const lockKey = createHash('sha256').update(workspace.id).digest('hex');
    const accessLock = path.join(rootDir, `.workspace-access-${lockKey}.lock`);
    const lockModule = new URL('../packages/core/dist/fleet/fileLock.js', import.meta.url).href;
    const isolationModule = new URL('../packages/core/dist/fleet/isolation.js', import.meta.url).href;
    const script = `
      import { withFleetFileLock } from ${JSON.stringify(lockModule)};
      import { writeWorkspaceFile } from ${JSON.stringify(isolationModule)};
      const workspace = ${JSON.stringify(workspace)};
      withFleetFileLock(${JSON.stringify(accessLock)}, () => {
        process.stdout.write('LOCKED\\n');
        // Model a file write that already resolved the workspace snapshot.
        // Removal must wait for this lease, then delete the completed write.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 350);
        writeWorkspaceFile(workspace, 'in-flight.txt', 'must be removed');
      });
    `;
    child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let childStderr = '';
    child.stderr.on('data', (chunk) => { childStderr += chunk.toString(); });
    const exited = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
    await new Promise((resolve, reject) => {
      let output = '';
      const timeout = setTimeout(() => {
        child.kill();
        reject(new Error(`Timed out waiting for child workspace lock. Output: ${output} ${childStderr}`));
      }, 10000);
      child.stdout.on('data', (chunk) => {
        output += chunk.toString();
        if (output.includes('LOCKED')) {
          clearTimeout(timeout);
          resolve();
        }
      });
      child.once('error', (error) => {
        clearTimeout(timeout);
        reject(error);
      });
    });

    manager.removeWorkspace(workspace.id, 'root', { deleteData: true });
    const childResult = await exited;
    assert.equal(childResult.code, 0, `child failed: ${childStderr}`);
    assert.equal(fs.existsSync(workspace.rootDir), false, 'deleteData must run after the in-flight writer releases its access lease');
    assert.equal(manager.listWorkspaces().some((entry) => entry.id === workspace.id), false);
  } finally {
    if (child && child.exitCode === null) child.kill();
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('manager source keeps file reads/writes and removal on the same workspace access lease', () => {
  const source = fs.readFileSync(new URL('../packages/core/src/fleet/manager.ts', import.meta.url), 'utf8');
  const removalStart = source.indexOf('  removeWorkspace(id: string');
  const removalEnd = source.indexOf('  /** Tạm dừng workspace', removalStart);
  const readStart = source.indexOf('  readWorkspaceFile(workspaceId: string');
  const writeStart = source.indexOf('  writeWorkspaceFile(workspaceId: string');
  const fileEnd = source.indexOf('  /** Đọc mẫu mức dùng', writeStart);
  assert.ok(removalStart >= 0 && removalEnd > removalStart);
  assert.ok(readStart >= 0 && writeStart > readStart && fileEnd > writeStart);
  assert.match(source.slice(removalStart, removalEnd), /withFleetWorkspaceAccessLock\(this\.rootDir, id/);
  assert.match(source.slice(readStart, writeStart), /withFleetWorkspaceAccessLock\(this\.rootDir, workspaceId/);
  assert.match(source.slice(writeStart, fileEnd), /withFleetWorkspaceAccessLock\(this\.rootDir, workspaceId/);
});


test('manager: denied workspace write waits for audit lease and records file.write-denied', async () => {
  const { rootDir, manager } = makeManager();
  let holder;
  let holderExit;
  try {
    const workspace = await manager.createWorkspace({ name: 'write-denied-audit', osUser: 'write-denied-audit' }, 'root');
    const auditModuleUrl = new URL('../packages/core/dist/fleet/index.js', import.meta.url).href;
    const outsideName = `fleet-write-denied-outside-${workspace.id}.txt`;
    const outsidePath = path.join(workspace.rootDir, '..', outsideName);
    const readyMarker = 'FLEET_WRITE_DENIED_AUDIT_LOCK_HELD';
    const holderSource = `
      import { withFleetAuditTransactionAsync } from ${JSON.stringify(auditModuleUrl)};
      await withFleetAuditTransactionAsync(
        ${JSON.stringify(rootDir)},
        { actor: 'lock-holder', action: 'test.write-denied-lock-holder', target: ${JSON.stringify(`workspace:${workspace.id}`)} },
        async () => {
          process.stdout.write(${JSON.stringify(readyMarker)});
          await new Promise((resolve) => setTimeout(resolve, 800));
        },
      );
    `;
    holder = spawn(process.execPath, ['--input-type=module', '-e', holderSource], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let stderr = '';
    holder.stdout.setEncoding('utf8');
    holder.stderr.setEncoding('utf8');
    holder.stdout.on('data', (chunk) => { output += chunk; });
    holder.stderr.on('data', (chunk) => { stderr += chunk; });
    holderExit = new Promise((resolve) => {
      holder.once('exit', (code, signal) => resolve({ code, signal }));
    });

    await new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        holder.stdout.off('data', onData);
        holder.off('exit', onExit);
      };
      const onData = () => {
        if (output.includes(readyMarker)) {
          cleanup();
          resolve();
        }
      };
      const onExit = (code, signal) => {
        if (!output.includes(readyMarker)) {
          cleanup();
          reject(new Error(`audit lock holder exited before acquiring the lease (code=${code}, signal=${signal}): ${stderr}`));
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`audit lock holder did not publish its readiness marker: ${stderr}`));
      }, 5_000);
      if (output.includes(readyMarker)) {
        cleanup();
        resolve();
        return;
      }
      holder.stdout.on('data', onData);
      holder.once('exit', onExit);
    });

    assert.equal(fs.existsSync(path.join(rootDir, 'fleet.jsonl.lock')), true,
      'the independent process must own the real audit lease before the denied write starts');
    const startedAt = Date.now();
    assert.throws(
      () => manager.writeWorkspaceFile(workspace.id, `../${outsideName}`, 'must-not-be-written', 'audit-lock-writer'),
      (error) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /workspace/i);
        return true;
      },
    );
    const waitedMs = Date.now() - startedAt;
    const holderResult = await holderExit;
    assert.equal(holderResult.code, 0, `audit lock holder must exit successfully: ${stderr}`);

    assert.ok(waitedMs >= 200,
      `the denied writer must wait for the held audit lease before returning; waited ${waitedMs}ms`);
    assert.equal(fs.existsSync(outsidePath), false, 'a denied traversal must not create a file outside the workspace');
    assert.equal(fs.existsSync(path.join(rootDir, 'fleet.jsonl.lock')), false,
      'the audit lease must be released after the holder transaction completes');

    const denied = manager.listAudit().filter((event) => event.action === 'file.write-denied');
    assert.equal(denied.length, 1, 'the failed workspace write must leave exactly one denial event');
    assert.equal(denied[0].actor, 'audit-lock-writer');
    assert.equal(denied[0].target, `workspace:${workspace.id}`);
    assert.equal(denied[0].detail?.relPath, `../${outsideName}`);
    assert.equal(manager.verifyAudit().ok, true, 'the denial event must retain the valid shared audit hash chain');
  } finally {
    if (holder && holder.exitCode === null && holder.signalCode === null) {
      holder.kill();
      if (holderExit) await holderExit;
    }
    await manager.dispose();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
