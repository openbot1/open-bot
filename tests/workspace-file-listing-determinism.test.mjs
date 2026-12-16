import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';

import { WorkspaceManager } from '../packages/core/dist/index.js';

const HOST_BUDGET = {
  cpuCores: 8,
  ramBytes: 8 * 1024 ** 3,
  diskBytes: 20 * 1024 ** 3,
};

test('workspace file listing returns a deterministic natural-order subset at the 200-entry cap', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-list-order-'));
  try {
    const manager = new WorkspaceManager({
      rootDir: path.join(root, 'workspaces'),
      hostBudget: HOST_BUDGET,
    });
    const workspace = manager.create({ id: 'list-order-test', backend: 'local' });
    const names = Array.from({ length: 202 }, (_, index) => `file-${index + 1}.txt`);
    // Case/accent tie variants are included where the filesystem can store
    // them as distinct entries; Windows and default macOS volumes may fold them.
    if (process.platform !== 'win32' && process.platform !== 'darwin') {
      names.push('File-1.txt', 'FILE-1.txt', 'fîle-1.txt');
    }

    // Deliberately create in reverse order so the result cannot rely on the
    // insertion order observed on a particular filesystem.
    for (const name of [...names].reverse()) {
      fs.writeFileSync(path.join(workspace.filesDir, name), name, 'utf8');
    }

    const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    const expected = [...names]
      .sort((left, right) => collator.compare(left, right) || (left < right ? -1 : left > right ? 1 : 0))
      .slice(0, 200);
    const actual = workspace.listFiles().map((entry) => entry.relPath);

    assert.equal(actual.length, 200);
    assert.deepEqual(actual, expected);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('workspace file listing refuses a symlink at the workspace files root', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation requires platform privileges on Windows');
    return;
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-list-root-link-'));
  try {
    const manager = new WorkspaceManager({
      rootDir: path.join(root, 'workspaces'),
      hostBudget: HOST_BUDGET,
    });
    const workspace = manager.create({ id: 'list-root-link-test', backend: 'local' });
    const filesDir = workspace.filesDir;
    const preservedDir = `${filesDir}.preserved`;
    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside);
    const canary = path.join(outside, 'canary.txt');
    fs.writeFileSync(canary, 'outside-workspace-data', 'utf8');

    fs.renameSync(filesDir, preservedDir);
    fs.symlinkSync(outside, filesDir, 'dir');

    assert.throws(
      () => workspace.listFiles(),
      /workspace files root must be a regular directory, not a symbolic link/,
    );
    assert.equal(fs.readFileSync(canary, 'utf8'), 'outside-workspace-data');
    assert.ok(fs.lstatSync(filesDir).isSymbolicLink());
    assert.ok(fs.statSync(preservedDir).isDirectory());
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('workspace file listing ignores symlinked descendants without exposing external metadata', (t) => {
  if (process.platform === 'win32') {
    t.skip('symlink creation requires platform privileges on Windows');
    return;
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-list-child-link-'));
  try {
    const manager = new WorkspaceManager({
      rootDir: path.join(root, 'workspaces'),
      hostBudget: HOST_BUDGET,
    });
    const workspace = manager.create({ id: 'list-child-link-test', backend: 'local' });
    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside);
    const outsideFile = path.join(outside, 'secret-name.txt');
    fs.writeFileSync(outsideFile, 'outside-canary', 'utf8');
    fs.writeFileSync(path.join(workspace.filesDir, 'visible.txt'), 'visible', 'utf8');
    fs.symlinkSync(outsideFile, path.join(workspace.filesDir, 'linked-file.txt'));
    fs.symlinkSync(outside, path.join(workspace.filesDir, 'linked-dir'), 'dir');

    const entries = workspace.listFiles();
    assert.deepEqual(entries.map((entry) => entry.relPath), ['visible.txt']);
    assert.equal(fs.readFileSync(outsideFile, 'utf8'), 'outside-canary');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('workspace manager rejects persisted filesDir or workspace dir redirected outside its root', () => {
  for (const field of ['filesDir', 'dir']) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-meta-redirect-'));
    try {
      const managerRoot = path.join(root, 'workspaces');
      const manager = new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET });
      const workspace = manager.create({ id: 'metadata-redirect-test', backend: 'local' });
      const outside = path.join(root, 'outside');
      fs.mkdirSync(outside);
      const canary = path.join(outside, 'private-name.txt');
      fs.writeFileSync(canary, 'outside-canary', 'utf8');

      const metaPath = path.join(workspace.meta.dir, 'workspace.json');
      const stored = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      stored[field] = field === 'filesDir' ? outside : path.join(outside, 'workspace-owner');
      fs.writeFileSync(metaPath, JSON.stringify(stored, null, 2) + '\n');

      const reopened = new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET });
      assert.deepEqual(reopened.list(), [], `tampered ${field} metadata must be omitted`);
      assert.throws(() => reopened.get(workspace.id), /unknown workspace/);
      assert.equal(fs.readFileSync(canary, 'utf8'), 'outside-canary');
      assert.equal(fs.existsSync(metaPath), true, 'invalid metadata is preserved for manual recovery');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test('a stale workspace handle refuses listing through a symlinked backend parent', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation requires platform privileges on Windows');
    return;
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-list-parent-link-'));
  try {
    const managerRoot = path.join(root, 'workspaces');
    const manager = new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET });
    const workspace = manager.create({ id: 'list-parent-link-test', backend: 'local' });
    const boxesDir = path.join(managerRoot, 'boxes');
    const preservedBoxes = path.join(managerRoot, 'boxes-preserved');
    const outside = path.join(root, 'outside-boxes');
    fs.mkdirSync(outside);
    const canary = path.join(outside, 'outside-only.txt');
    fs.writeFileSync(canary, 'outside-parent-canary', 'utf8');

    fs.renameSync(boxesDir, preservedBoxes);
    fs.symlinkSync(outside, boxesDir, 'dir');

    assert.throws(
      () => workspace.listFiles(),
      /workspace files directory contains a symbolic link/,
    );
    const reopened = new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET });
    assert.throws(() => reopened.get(workspace.id), /unknown workspace/);
    assert.equal(fs.readFileSync(canary, 'utf8'), 'outside-parent-canary');
    assert.ok(fs.lstatSync(boxesDir).isSymbolicLink());
    assert.ok(fs.statSync(preservedBoxes).isDirectory());
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('workspace manager refuses creation through a pre-existing symlinked boxes root', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation requires platform privileges on Windows');
    return;
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-create-box-link-'));
  try {
    const managerRoot = path.join(root, 'workspaces');
    fs.mkdirSync(managerRoot);
    const outside = path.join(root, 'outside-boxes');
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(managerRoot, 'boxes'), 'dir');
    const manager = new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET });

    assert.throws(
      () => manager.create({ id: 'box-root-link-create', backend: 'local' }),
      /workspace files directory contains a symbolic link/,
    );
    assert.deepEqual(fs.readdirSync(outside), []);
    assert.equal(manager.allocated.workspaces, 0, 'rejected create must release its quota allocation');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('workspace manager refuses to adopt an orphaned backend directory without metadata', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-orphan-box-'));
  try {
    const managerRoot = path.join(root, 'workspaces');
    const orphanBoxDir = path.join(managerRoot, 'boxes', 'ws-orphan-box', 'workspace');
    fs.mkdirSync(orphanBoxDir, { recursive: true });
    const canary = path.join(orphanBoxDir, 'preserve.txt');
    fs.writeFileSync(canary, 'orphaned-user-data', 'utf8');

    const manager = new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET });
    assert.throws(
      () => manager.create({ id: 'orphan-box', backend: 'local' }),
      /workspace "orphan-box" or its backend files already exist/,
    );
    assert.equal(fs.readFileSync(canary, 'utf8'), 'orphaned-user-data');
    assert.equal(manager.allocated.workspaces, 0, 'refused orphan adoption must not leak quota');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('workspace manager fails closed on malformed persisted lifecycle, quota, usage and isolation metadata', () => {
  const mutations = [
    ['createdAt', (meta) => { meta.createdAt = 'not-a-date'; }],
    ['updatedAt', (meta) => { meta.updatedAt = 42; }],
    ['quota', (meta) => { meta.quota.timeoutMs = 'unbounded'; }],
    ['usage', (meta) => { meta.usage.runs = null; }],
    ['usage-window', (meta) => { meta.usage.windowStart = 'not-a-date'; }],
    ['status', (meta) => { meta.status = 'running-forever'; }],
    ['profile', (meta) => { meta.profile = 'untrusted-profile'; }],
    ['profile-null', (meta) => { meta.profile = null; }],
    ['isolation', (meta) => { meta.lastIsolation = { kind: 'unknown', isolated: true, detail: 'forged' }; }],
    ['botId', (meta) => { meta.botId = []; }],
  ];

  for (const [field, mutate] of mutations) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-invalid-meta-'));
    try {
      const managerRoot = path.join(root, 'workspaces');
      const manager = new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET });
      const workspace = manager.create({ id: 'invalid-meta-test', backend: 'local' });
      const metaPath = path.join(workspace.meta.dir, 'workspace.json');
      const stored = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      mutate(stored);
      fs.writeFileSync(metaPath, JSON.stringify(stored, null, 2) + '\n');

      const reopened = new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET });
      assert.deepEqual(reopened.list(), [], `corrupted ${field} metadata must not be listed`);
      assert.throws(() => reopened.get(workspace.id), /unknown workspace/);
      assert.equal(reopened.destroy(workspace.id), false);
      assert.equal(fs.existsSync(metaPath), true, `corrupted ${field} user data must remain untouched`);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test('reopening a persisted container workspace without its runtime fails closed instead of splitting file and exec trees', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-container-reopen-fallback-'));
  try {
    const workspacesRoot = path.join(root, 'workspaces');
    const containerRunner = {
      commandAvailable: (command) => command === 'docker',
      run: async () => ({ exitCode: 0, stdout: '', stderr: '', timedOut: false }),
    };
    const containerManager = new WorkspaceManager({
      rootDir: workspacesRoot,
      hostBudget: HOST_BUDGET,
      containerRunner,
    });
    const containerWorkspace = containerManager.create({ id: 'container-reopen', backend: 'container' });
    containerWorkspace.writeFile('container-data.txt', 'preserve-this-data');
    const persistedFilesDir = containerWorkspace.filesDir;
    assert.equal(fs.readFileSync(path.join(persistedFilesDir, 'container-data.txt'), 'utf8'), 'preserve-this-data');

    const sameRuntimeManager = new WorkspaceManager({
      rootDir: workspacesRoot,
      hostBudget: HOST_BUDGET,
      containerRunner,
    });
    const reopenedWithRuntime = sameRuntimeManager.get('container-reopen');
    assert.equal(reopenedWithRuntime.backendKind, 'container');
    assert.equal(reopenedWithRuntime.readFile('container-data.txt'), 'preserve-this-data');

    const localOnlyManager = new WorkspaceManager({
      rootDir: workspacesRoot,
      hostBudget: HOST_BUDGET,
      containerRunner: {
        commandAvailable: () => false,
        run: async () => ({ exitCode: 0, stdout: '', stderr: '', timedOut: false }),
      },
    });
    assert.throws(
      () => localOnlyManager.get('container-reopen'),
      /cannot safely fall back.*persisted files directory differs/i,
    );
    assert.equal(
      fs.readFileSync(path.join(persistedFilesDir, 'container-data.txt'), 'utf8'),
      'preserve-this-data',
    );
    const localFilesDir = path.join(workspacesRoot, 'boxes', 'ws-container-reopen', 'workspace');
    assert.equal(fs.existsSync(localFilesDir), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('workspace manager refuses a symlinked workspace metadata file without following or deleting its target', (t) => {
  if (process.platform === 'win32') {
    t.skip('file symlink creation requires platform privileges on Windows');
    return;
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-meta-link-'));
  try {
    const managerRoot = path.join(root, 'workspaces');
    const manager = new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET });
    const workspace = manager.create({ id: 'meta-link-test', backend: 'local' });
    const metaPath = path.join(workspace.meta.dir, 'workspace.json');
    const savedMeta = path.join(workspace.meta.dir, 'workspace.json.saved');
    const externalMeta = path.join(root, 'external-workspace.json');
    const original = fs.readFileSync(metaPath, 'utf8');
    fs.writeFileSync(externalMeta, original, 'utf8');
    fs.renameSync(metaPath, savedMeta);
    fs.symlinkSync(externalMeta, metaPath);

    const reopened = new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET });
    assert.deepEqual(reopened.list(), []);
    assert.throws(() => reopened.get(workspace.id), /unknown workspace/);
    assert.equal(reopened.destroy(workspace.id), false);
    assert.equal(fs.readFileSync(externalMeta, 'utf8'), original);
    assert.ok(fs.lstatSync(metaPath).isSymbolicLink());
    assert.equal(fs.readFileSync(savedMeta, 'utf8'), original);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('legacy workspace metadata without profile reopens with the documented standard default without rewriting the file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-legacy-profile-'));
  try {
    const managerRoot = path.join(root, 'workspaces');
    const manager = new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET });
    const workspace = manager.create({ id: 'legacy-profile-test', backend: 'local' });
    workspace.writeFile('legacy-data.txt', 'preserve-legacy-workspace');

    const metaPath = path.join(workspace.meta.dir, 'workspace.json');
    const stored = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    delete stored.profile;
    const legacyMetadata = JSON.stringify(stored, null, 2) + '\n';
    fs.writeFileSync(metaPath, legacyMetadata, 'utf8');

    const reopenedManager = new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET });
    const listed = reopenedManager.list().find((entry) => entry.id === workspace.id);
    assert.equal(listed?.profile, 'standard');

    const reopened = reopenedManager.get(workspace.id);
    assert.equal(reopened.meta.profile, 'standard');
    assert.equal(reopened.readFile('legacy-data.txt'), 'preserve-legacy-workspace');
    assert.equal(
      fs.readFileSync(metaPath, 'utf8'),
      legacyMetadata,
      'opening an older workspace must not silently rewrite its persisted metadata',
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('workspace manager preserves legacy metadata without an explicit profile', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-legacy-profile-'));
  try {
    const managerRoot = path.join(root, 'workspaces');
    const manager = new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET });
    const workspace = manager.create({ id: 'legacy-profile-test', backend: 'local' });
    const metaPath = path.join(workspace.meta.dir, 'workspace.json');
    const stored = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    delete stored.profile;
    const legacyBytes = JSON.stringify(stored, null, 2) + '\n';
    fs.writeFileSync(metaPath, legacyBytes, 'utf8');

    const reopened = new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET });
    const restored = reopened.get(workspace.id);
    assert.equal(restored.meta.profile, 'standard');
    assert.equal(reopened.list().find((entry) => entry.id === workspace.id)?.profile, 'standard');
    assert.equal(fs.readFileSync(metaPath, 'utf8'), legacyBytes, 'opening legacy metadata must not rewrite the persisted file');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('snapshot, restore and destroy share active-exec protection across manager instances', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-active-exec-'));
  try {
    const managerRoot = path.join(root, 'workspaces');
    let signalExecStarted;
    let releaseExec;
    const execStarted = new Promise((resolve) => {
      signalExecStarted = resolve;
    });
    // This test exercises the shared active-exec lifecycle counter, not the
    // OS sandbox itself. Hold the injected container exec open deterministically
    // so the guard assertions never depend on runner namespace availability.
    const containerRunner = {
      commandAvailable: (command) => command === 'docker',
      run: async (_command, args) => {
        if (args[0] === 'exec') {
          signalExecStarted();
          return new Promise((resolve) => {
            releaseExec = () => resolve({
              exitCode: 0,
              stdout: '',
              stderr: '',
              timedOut: false,
            });
          });
        }
        return { exitCode: 0, stdout: '', stderr: '', timedOut: false };
      },
    };
    const managerOptions = {
      rootDir: managerRoot,
      hostBudget: HOST_BUDGET,
      containerRunner,
    };
    const manager = new WorkspaceManager(managerOptions);
    const workspace = manager.create({ id: 'active-exec-guard-test', backend: 'container' });
    const snapshot = workspace.createSnapshot('before-live-command');

    const sameManagerHandle = manager.get(workspace.id);
    const freshManager = new WorkspaceManager(managerOptions);
    const separateManagerHandle = freshManager.get(workspace.id);
    const command = workspace.exec('node', ['-e', 'setTimeout(() => {}, 750)']);
    await execStarted;

    try {
      // The process-shared active count is incremented synchronously before the backend awaits exec.
      for (const handle of [workspace, sameManagerHandle, separateManagerHandle]) {
        assert.throws(
          () => handle.createSnapshot('while-command-runs'),
          /workspace commands are running/,
        );
        assert.throws(
          () => handle.restoreSnapshot(snapshot.id),
          /workspace commands are running/,
        );
        assert.throws(
          () => handle.listFiles(),
          /cannot list workspace files while workspace commands are running/,
        );
      }
      assert.throws(() => manager.destroy(workspace.id), /workspace commands are running/);
      assert.throws(() => freshManager.destroy(workspace.id), /workspace commands are running/);
    } finally {
      assert.equal(typeof releaseExec, 'function', 'fake runner reached the pending exec');
      releaseExec();
      const result = await command;
      assert.equal(result.exitCode, 0, result.stderr);
    }

    assert.doesNotThrow(() => separateManagerHandle.restoreSnapshot(snapshot.id));
    assert.doesNotThrow(() => separateManagerHandle.listFiles());
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('workspace file listing refuses to scan more than 10000 directory entries', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-list-scan-limit-'));
  try {
    const manager = new WorkspaceManager({
      rootDir: path.join(root, 'workspaces'),
      hostBudget: HOST_BUDGET,
    });
    const workspace = manager.create({ id: 'list-scan-limit-test', backend: 'local' });
    for (let index = 0; index < 10_001; index += 1) {
      fs.writeFileSync(path.join(workspace.filesDir, `entry-${String(index).padStart(5, '0')}.txt`), '');
    }

    assert.throws(
      () => workspace.listFiles(),
      /workspace file listing exceeds the 10000 scanned-entry limit/,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
