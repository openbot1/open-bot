import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import fsDefault from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';

import { WorkspaceManager, WorkspaceSnapshotStore } from '../packages/core/dist/index.js';

const tempDirs = [];

// Read repository source files relative to this test module for source-contract assertions.
const read = (relativePath) => fs.readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8');
const HOST_BUDGET = {
  cpuCores: 8,
  ramBytes: 8 * 1024 ** 3,
  diskBytes: 20 * 1024 ** 3,
};

function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-snapshot-paths-'));
  tempDirs.push(root);
  const manager = new WorkspaceManager({
    rootDir: path.join(root, 'workspaces'),
    hostBudget: HOST_BUDGET,
  });
  const workspace = manager.create({ id: 'snapshot-path-test', backend: 'local' });
  workspace.writeFile('state.txt', 'snapshot-state');
  const snapshot = workspace.createSnapshot('before');
  return { root, manager, workspace, snapshot };
}

function writeManifest(workspace, snapshot, mutate) {
  const dir = path.join(workspace.meta.dir, 'snapshots', snapshot.id);
  const manifestPath = path.join(dir, 'manifest.json');
  const snapshotPath = path.join(dir, 'snapshot.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  mutate(manifest);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

  const meta = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  meta.fileCount = manifest.length;
  meta.totalBytes = manifest.reduce((sum, entry) => sum + entry.sizeBytes, 0);
  meta.manifestSha256 = crypto.createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
  fs.writeFileSync(snapshotPath, JSON.stringify(meta, null, 2) + '\n');
  return manifest;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

test('workspace exec concurrency cap is shared across fresh managers and handles', async () => {
  const { root, manager, workspace } = makeWorkspace();
  const freshManagers = Array.from({ length: 3 }, () => new WorkspaceManager({
    rootDir: path.join(root, 'workspaces'),
    hostBudget: HOST_BUDGET,
  }));
  const handles = [workspace, ...freshManagers.map((fresh) => fresh.get(workspace.id))];
  const releaseExecs = [];
  const restoreBackends = [];
  const commands = [];

  try {
    for (const [index, handle] of handles.entries()) {
      const backend = handle.backend;
      const originalExec = backend.exec;
      restoreBackends.push(() => { backend.exec = originalExec; });
      backend.exec = (meta, command, args) => new Promise((resolve) => {
        releaseExecs[index] = () => resolve({
          workspaceId: meta.id,
          command,
          args: [...args],
          isolation: { kind: 'none', isolated: false, detail: 'controlled test backend; no process launched' },
          exitCode: 0,
          signal: null,
          stdout: '',
          stderr: '',
          timedOut: false,
          writeCapExceeded: false,
          quotaDenied: false,
          workspaceBytes: meta.usage.diskBytes,
          durationMs: 1,
        });
      });
      commands.push(handle.exec('node', [`controlled-${index}`]));
    }

    assert.equal(releaseExecs.length, 4);
    assert.ok(releaseExecs.every((release) => typeof release === 'function'));

    const overflowManager = new WorkspaceManager({
      rootDir: path.join(root, 'workspaces'),
      hostBudget: HOST_BUDGET,
    });
    const overflowWorkspace = overflowManager.get(workspace.id);
    const denied = await overflowWorkspace.exec('node', ['fifth-handle']);
    assert.equal(denied.exitCode, null);
    assert.match(denied.stderr, /too many concurrent execs/);
  } finally {
    for (const release of releaseExecs) release?.();
    await Promise.all(commands);
    for (const restore of restoreBackends.reverse()) restore();
  }
});

test('concurrent exec completions merge persisted usage counters across fresh managers', async () => {
  const { root, workspace } = makeWorkspace();
  const freshManager = new WorkspaceManager({
    rootDir: path.join(root, 'workspaces'),
    hostBudget: HOST_BUDGET,
  });
  const other = freshManager.get(workspace.id);
  const handles = [workspace, other];
  const releases = [];
  const restores = [];
  const commands = [];

  try {
    for (const [index, handle] of handles.entries()) {
      const backend = handle.backend;
      const originalExec = backend.exec;
      restores.push(() => { backend.exec = originalExec; });
      backend.exec = (meta, command, args) => new Promise((resolve) => {
        releases[index] = () => resolve({
          workspaceId: meta.id,
          command,
          args: [...args],
          isolation: { kind: 'none', isolated: false, detail: 'controlled test backend; no process launched' },
          exitCode: 0,
          signal: null,
          stdout: '',
          stderr: '',
          timedOut: false,
          writeCapExceeded: false,
          quotaDenied: false,
          workspaceBytes: meta.usage.diskBytes,
          durationMs: index === 0 ? 7 : 11,
        });
      });
      commands.push(handle.exec('node', [`concurrent-usage-${index}`]));
    }

    assert.equal(releases.length, 2);
    assert.ok(releases.every((release) => typeof release === 'function'));

    // Complete the first handle, then the second handle that still began from
    // the same stale in-memory usage snapshot.
    releases[0]();
    await commands[0];
    const afterFirst = JSON.parse(
      fs.readFileSync(path.join(workspace.meta.dir, 'workspace.json'), 'utf8'),
    );
    assert.equal(afterFirst.usage.runs, 1);
    assert.equal(afterFirst.usage.wallMs, 7);

    releases[1]();
    await commands[1];
    const persisted = JSON.parse(
      fs.readFileSync(path.join(workspace.meta.dir, 'workspace.json'), 'utf8'),
    );
    assert.equal(persisted.usage.runs, 2, 'second completion must merge with the first persisted run');
    assert.equal(persisted.usage.wallMs, 18, 'wall time from both handles must be retained');
    assert.equal(persisted.usage.bytesWritten, 0, 'no workspace files changed in this controlled test');

    const verificationManager = new WorkspaceManager({
      rootDir: path.join(root, 'workspaces'),
      hostBudget: HOST_BUDGET,
    });
    assert.equal(verificationManager.get(workspace.id).meta.usage.runs, 2);
    assert.equal(verificationManager.get(workspace.id).meta.usage.wallMs, 18);
  } finally {
    for (const release of releases) release?.();
    await Promise.allSettled(commands);
    for (const restore of restores.reverse()) restore();
  }
});

test('snapshot restore honors a persisted quota reduction even when the Workspace handle is stale', () => {
  const { workspace, snapshot } = makeWorkspace();
  workspace.writeFile('live-only.txt', 'preserve-live-data');
  const filesDir = workspace.meta.filesDir;
  const beforeEntries = fs.readdirSync(filesDir).sort();
  const beforeContents = new Map(beforeEntries.map((entry) => [
    entry,
    fs.readFileSync(path.join(filesDir, entry), 'utf8'),
  ]));

  // Simulate WorkspaceManager.updateQuota() after this Workspace handle was
  // opened. The in-memory handle still has the old quota; disk metadata is
  // authoritative for a restore initiated through that stale handle.
  const metadataPath = path.join(workspace.meta.dir, 'workspace.json');
  const persisted = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  persisted.quota.diskBytes = Math.max(1, snapshot.totalBytes - 1);
  fs.writeFileSync(metadataPath, JSON.stringify(persisted, null, 2) + '\n');
  assert.ok(workspace.meta.quota.diskBytes > snapshot.totalBytes, 'the test must keep the handle quota stale');

  const verification = new WorkspaceSnapshotStore().verify(workspace.meta, snapshot.id);
  assert.equal(verification.ok, false, 'verify must report a snapshot that exceeds the current persisted quota');
  assert.match(verification.problems.join('; '), /exceeds current workspace disk quota/);

  assert.throws(
    () => workspace.restoreSnapshot(snapshot.id),
    /exceeds current workspace disk quota/,
  );
  assert.deepEqual(fs.readdirSync(filesDir).sort(), beforeEntries);
  for (const entry of beforeEntries) {
    assert.equal(
      fs.readFileSync(path.join(filesDir, entry), 'utf8'),
      beforeContents.get(entry),
      `refused restore must preserve ${entry}`,
    );
  }
});

test('snapshot restore rejects a manifest whose digest no longer matches metadata', () => {
  const { workspace, snapshot } = makeWorkspace();
  workspace.writeFile('state.txt', 'live-state');

  const dir = path.join(workspace.meta.dir, 'snapshots', snapshot.id);
  const manifestPath = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest[0].sha256 = '0'.repeat(64);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

  const store = new WorkspaceSnapshotStore();
  const verified = store.verify(workspace.meta, snapshot.id);
  assert.equal(verified.ok, false);
  assert.match(verified.problems.join('; '), /manifest integrity check failed/);
  assert.throws(() => workspace.restoreSnapshot(snapshot.id), /manifest integrity check failed/);
  assert.equal(workspace.readFile('state.txt'), 'live-state', 'rejected restore must leave workspace files unchanged');
});

test('snapshot restore rejects traversal paths even when a modified manifest digest is internally consistent', () => {
  const { root, workspace, snapshot } = makeWorkspace();
  workspace.writeFile('state.txt', 'live-state');
  const externalFile = path.join(root, 'outside-canary.txt');
  fs.writeFileSync(externalFile, 'must-stay-unchanged');

  const snapshotFilesDir = path.join(workspace.meta.dir, 'snapshots', snapshot.id, 'files');
  const relativeEscape = path.relative(snapshotFilesDir, externalFile).split(path.sep).join('/');
  assert.match(relativeEscape, /(^|\/)\.\.($|\/)/);
  writeManifest(workspace, snapshot, (manifest) => {
    manifest[0].relPath = relativeEscape;
    manifest[0].sizeBytes = fs.statSync(externalFile).size;
    manifest[0].sha256 = crypto.createHash('sha256').update(fs.readFileSync(externalFile)).digest('hex');
  });

  const store = new WorkspaceSnapshotStore();
  const verified = store.verify(workspace.meta, snapshot.id);
  assert.equal(verified.ok, false);
  assert.match(verified.problems.join('; '), /escapes its root|unsafe relative path/);
  assert.throws(() => workspace.restoreSnapshot(snapshot.id), /escapes its root|unsafe relative path/);
  assert.equal(fs.readFileSync(externalFile, 'utf8'), 'must-stay-unchanged');
  assert.equal(workspace.readFile('state.txt'), 'live-state', 'rejected traversal restore must not alter the workspace');
});

test('snapshot restore rejects a symlink destination before moving existing workspace files', () => {
  if (process.platform === 'win32') return;
  const { root, workspace, snapshot } = makeWorkspace();
  const externalFile = path.join(root, 'outside-destination.txt');
  fs.writeFileSync(externalFile, 'external-canary');
  workspace.writeFile('state.txt', 'live-state');

  const destination = path.join(workspace.meta.filesDir, 'state.txt');
  fs.rmSync(destination, { force: true });
  fs.symlinkSync(externalFile, destination);

  const store = new WorkspaceSnapshotStore();
  const verified = store.verify(workspace.meta, snapshot.id);
  assert.equal(verified.ok, false);
  assert.match(verified.problems.join('; '), /symbolic link|symlink/);
  assert.throws(() => workspace.restoreSnapshot(snapshot.id), /symbolic link|symlink/);
  assert.equal(fs.readFileSync(externalFile, 'utf8'), 'external-canary');
  assert.ok(fs.lstatSync(destination).isSymbolicLink(), 'rejected restore must not replace or follow the symlink');
});


test('snapshot restore does not follow a destination symlink planted after path validation', (t) => {
  if (process.platform === 'win32') {
    t.skip('file symlink creation requires platform privileges on Windows');
    return;
  }

  const { root, workspace, snapshot } = makeWorkspace();
  workspace.writeFile('state.txt', 'live-state');
  const externalFile = path.join(root, 'outside-raced-destination.txt');
  fs.writeFileSync(externalFile, 'outside-canary', 'utf8');

  const snapshotFilesDir = path.join(
    workspace.meta.dir,
    'snapshots',
    snapshot.id,
    'files',
  );
  const destination = path.join(workspace.meta.filesDir, 'state.txt');
  const originalCopyFileSync = fsDefault.copyFileSync;
  let planted = false;

  try {
    // Restore validates the missing destination before copy. Plant a symlink
    // at that exact final component immediately before the underlying copy.
    fsDefault.copyFileSync = (source, target, mode) => {
      const sourcePath = path.resolve(String(source));
      if (!planted && sourcePath.startsWith(path.resolve(snapshotFilesDir) + path.sep)) {
        fs.symlinkSync(externalFile, String(target));
        planted = true;
      }
      return originalCopyFileSync(source, target, mode);
    };
    syncBuiltinESMExports();

    assert.throws(
      () => workspace.restoreSnapshot(snapshot.id),
      /restore failed, workspace rolled back/,
    );
  } finally {
    fsDefault.copyFileSync = originalCopyFileSync;
    syncBuiltinESMExports();
  }

  assert.equal(planted, true, 'the test must plant the symlink after restore path validation');
  assert.equal(fs.readFileSync(externalFile, 'utf8'), 'outside-canary');
  assert.equal(workspace.readFile('state.txt'), 'live-state', 'failed restore must roll back original workspace data');
  assert.equal(fs.lstatSync(destination).isSymbolicLink(), false, 'rollback must restore a regular destination file');
});


test('snapshot restore rejects a symlink inside the snapshot source tree', () => {
  if (process.platform === 'win32') return;
  const { root, workspace, snapshot } = makeWorkspace();
  const externalFile = path.join(root, 'outside-source.txt');
  fs.writeFileSync(externalFile, 'external-source-canary');

  const snapshotFilesDir = path.join(workspace.meta.dir, 'snapshots', snapshot.id, 'files');
  const sourceLink = path.join(snapshotFilesDir, 'linked.txt');
  fs.symlinkSync(externalFile, sourceLink);
  writeManifest(workspace, snapshot, (manifest) => {
    manifest[0].relPath = 'linked.txt';
    manifest[0].sizeBytes = fs.statSync(externalFile).size;
    manifest[0].sha256 = crypto.createHash('sha256').update(fs.readFileSync(externalFile)).digest('hex');
  });

  const store = new WorkspaceSnapshotStore();
  const verified = store.verify(workspace.meta, snapshot.id);
  assert.equal(verified.ok, false);
  assert.match(verified.problems.join('; '), /symbolic link|symlink/);
  assert.throws(() => workspace.restoreSnapshot(snapshot.id), /symbolic link|symlink/);
  assert.equal(fs.readFileSync(externalFile, 'utf8'), 'external-source-canary');
  assert.equal(workspace.readFile('state.txt'), 'snapshot-state', 'rejected source symlink must leave workspace unchanged');
});

test('snapshot restore rejects absolute, Windows drive and duplicate manifest paths', () => {
  for (const unsafePath of ['/tmp/open-bot-outside', 'C:/Windows/win.ini', 'folder/../outside.txt']) {
    const { workspace, snapshot } = makeWorkspace();
    workspace.writeFile('state.txt', 'live-state');
    writeManifest(workspace, snapshot, (manifest) => {
      manifest[0].relPath = unsafePath;
    });

    const store = new WorkspaceSnapshotStore();
    const verified = store.verify(workspace.meta, snapshot.id);
    assert.equal(verified.ok, false, `expected rejection for ${unsafePath}`);
    assert.throws(
      () => workspace.restoreSnapshot(snapshot.id),
      /unsafe relative path|escapes its root/,
      `expected restore rejection for ${unsafePath}`,
    );
    assert.equal(workspace.readFile('state.txt'), 'live-state');
  }

  const { workspace, snapshot } = makeWorkspace();
  workspace.writeFile('state.txt', 'live-state');
  writeManifest(workspace, snapshot, (manifest) => {
    manifest.push({ ...manifest[0] });
  });
  const store = new WorkspaceSnapshotStore();
  const verified = store.verify(workspace.meta, snapshot.id);
  assert.equal(verified.ok, false);
  assert.match(verified.problems.join('; '), /duplicate or conflicting path/);
  assert.throws(() => workspace.restoreSnapshot(snapshot.id), /duplicate or conflicting path/);
  assert.equal(workspace.readFile('state.txt'), 'live-state');
});

test('snapshot restore rejects malformed snapshot metadata before listing or restoring it', () => {
  for (const mutate of [
    (meta) => { meta.createdAt = 'not-a-date'; },
    (meta) => { meta.quota.timeoutMs = 'unbounded'; },
  ]) {
    const { workspace, snapshot } = makeWorkspace();
    workspace.writeFile('state.txt', 'live-state');
    const snapshotPath = path.join(workspace.meta.dir, 'snapshots', snapshot.id, 'snapshot.json');
    const meta = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
    mutate(meta);
    fs.writeFileSync(snapshotPath, JSON.stringify(meta, null, 2) + '\n');

    const store = new WorkspaceSnapshotStore();
    const verified = store.verify(workspace.meta, snapshot.id);
    assert.equal(verified.ok, false);
    assert.match(verified.problems.join('; '), /invalid metadata fields|invalid quota metadata/);
    assert.throws(
      () => workspace.restoreSnapshot(snapshot.id),
      /invalid metadata fields|invalid quota metadata/,
    );
    assert.equal(workspace.readFile('state.txt'), 'live-state');
    assert.equal(store.list(workspace.meta).some((entry) => entry.id === snapshot.id), false);
  }
});

test('snapshot create and restore refuse to race with an active exec across fresh managers and Workspace instances', async () => {
  const { root, manager, workspace, snapshot } = makeWorkspace();
  // Both manager.get() and a separate manager create independent Workspace
  // objects for this same persisted directory, as workspaceTools does.
  const sameManagerInstance = manager.get(workspace.id);
  const freshManager = new WorkspaceManager({
    rootDir: path.join(root, 'workspaces'),
    hostBudget: HOST_BUDGET,
  });
  const separateManagerInstance = freshManager.get(workspace.id);

  // Exercise the shared active-exec registry with a controlled backend. The
  // guard/registry is under test here; spawning a real process would make this
  // regression depend on the host's optional bubblewrap namespace support.
  const backend = workspace.backend;
  const originalExec = backend.exec;
  let finishExec;
  backend.exec = () => new Promise((resolve) => {
    finishExec = () => resolve({
      workspaceId: workspace.id,
      command: 'node',
      args: ['controlled-active-exec'],
      isolation: { kind: 'none', isolated: false, detail: 'test-controlled backend; no process launched' },
      exitCode: 0,
      signal: null,
      stdout: '',
      stderr: '',
      timedOut: false,
      writeCapExceeded: false,
      quotaDenied: false,
      workspaceBytes: workspace.meta.usage.diskBytes,
      durationMs: 1,
    });
  });
  const command = workspace.exec('node', ['controlled-active-exec']);

  try {
    assert.equal(typeof finishExec, 'function', 'the controlled backend must be holding an active exec');
    for (const other of [workspace, sameManagerInstance, separateManagerInstance]) {
      assert.throws(
        () => other.createSnapshot('while-command-runs'),
        /workspace commands are running/,
      );
      assert.throws(
        () => other.restoreSnapshot(snapshot.id),
        /workspace commands are running/,
      );
      assert.throws(
        () => other.readFile('state.txt'),
        /workspace commands are running/,
      );
      assert.throws(
        () => other.listFiles(),
        /workspace commands are running/,
      );
      assert.throws(
        () => other.writeFile('blocked-during-exec.txt', 'must-not-write'),
        /workspace commands are running/,
      );
      assert.throws(
        () => other.refreshUsage(),
        /workspace commands are running/,
      );
      assert.throws(
        () => other.status(),
        /workspace commands are running/,
      );
    }
    assert.throws(
      () => manager.destroy(workspace.id),
      /workspace commands are running/,
    );
    assert.throws(
      () => freshManager.destroy(workspace.id),
      /workspace commands are running/,
    );
    // Quota updates persist a new metadata object. Refuse them across both
    // managers while the active handle still owns a stale metadata snapshot.
    assert.throws(
      () => manager.updateQuota(workspace.id, workspace.meta.quota),
      /workspace commands are running/,
    );
    assert.throws(
      () => freshManager.updateQuota(workspace.id, workspace.meta.quota),
      /workspace commands are running/,
    );
  } finally {
    finishExec?.();
    await command;
    backend.exec = originalExec;
  }

  assert.doesNotThrow(() => separateManagerInstance.restoreSnapshot(snapshot.id));
  assert.equal(separateManagerInstance.readFile('state.txt'), 'snapshot-state');
  assert.doesNotThrow(() => separateManagerInstance.writeFile('after-exec.txt', 'now-allowed'));
  assert.equal(separateManagerInstance.readFile('after-exec.txt'), 'now-allowed');
  assert.equal(fs.existsSync(path.join(workspace.meta.filesDir, 'blocked-during-exec.txt')), false);
});

test('snapshot creation fails closed and removes partial metadata when a workspace subtree cannot be read', (t) => {
  if (process.platform === 'win32' || (typeof process.getuid === 'function' && process.getuid() === 0)) {
    t.skip('directory permission denial is not reliable on Windows or a root test runner');
    return;
  }

  const { workspace, snapshot } = makeWorkspace();
  const unreadableDir = path.join(workspace.meta.filesDir, 'zz-unreadable');
  fs.mkdirSync(unreadableDir);
  fs.chmodSync(unreadableDir, 0);

  try {
    assert.throws(
      () => workspace.createSnapshot('must-not-be-partial'),
      (error) => error && ['EACCES', 'EPERM'].includes(error.code),
      'an unreadable subtree must abort snapshot creation instead of being silently omitted',
    );
  } finally {
    fs.chmodSync(unreadableDir, 0o700);
  }

  const snapshotDirs = fs.readdirSync(path.join(workspace.meta.dir, 'snapshots'))
    .filter((entry) => entry.startsWith('snap-'))
    .sort();
  assert.deepEqual(snapshotDirs, [snapshot.id], 'failed creation must remove its partial snapshot directory');
  assert.deepEqual(workspace.listSnapshots().map((entry) => entry.id), [snapshot.id]);
});


test('snapshot restore does not follow a pre-existing predictable backup symlink', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation requires platform privileges on Windows');
    return;
  }

  const { root, workspace, snapshot } = makeWorkspace();
  workspace.writeFile('state.txt', 'live-state');
  const outsideDir = path.join(root, 'outside-backup');
  fs.mkdirSync(outsideDir);
  fs.writeFileSync(path.join(outsideDir, 'keep.txt'), 'external-canary');

  const predictableBackup = path.join(
    workspace.meta.dir,
    `.restore-backup-${(123456).toString(36)}`,
  );
  fs.symlinkSync(outsideDir, predictableBackup, 'dir');

  const originalNow = Date.now;
  Date.now = () => 123456;
  try {
    workspace.restoreSnapshot(snapshot.id);
  } finally {
    Date.now = originalNow;
    fs.unlinkSync(predictableBackup);
  }

  assert.equal(fs.readFileSync(path.join(outsideDir, 'keep.txt'), 'utf8'), 'external-canary');
  assert.equal(fs.existsSync(path.join(outsideDir, 'state.txt')), false, 'restore must not move workspace files through the planted backup symlink');
  assert.equal(workspace.readFile('state.txt'), 'snapshot-state');
});


test('snapshot creation refuses symlinks instead of silently omitting workspace entries', (t) => {
  if (process.platform === 'win32') {
    t.skip('symlink creation requires platform privileges on Windows');
    return;
  }

  const { root, workspace, snapshot } = makeWorkspace();
  const outsideFile = path.join(root, 'outside-snapshot-file.txt');
  fs.writeFileSync(outsideFile, 'outside-canary');
  fs.symlinkSync(outsideFile, path.join(workspace.meta.filesDir, 'linked-outside.txt'));

  assert.throws(
    () => workspace.createSnapshot('must-not-omit-symlink'),
    /does not support symbolic links|does not support non-regular entries/,
  );
  const snapshotDirs = fs.readdirSync(path.join(workspace.meta.dir, 'snapshots'))
    .filter((entry) => entry.startsWith('snap-'))
    .sort();
  assert.deepEqual(snapshotDirs, [snapshot.id], 'unsupported entries must not leave a partial snapshot');
});


test('snapshot manifest measures the copied payload rather than the mutable live source', () => {
  const source = fs.readFileSync(
    new URL('../packages/core/src/workspace/snapshot.ts', import.meta.url),
    'utf8',
  );
  assert.match(
    source,
    /fs\.copyFileSync\(file, dest\);[\s\S]*?const sizeBytes = fs\.statSync\(dest\)\.size;[\s\S]*?sha256: sha256File\(dest\)/,
  );
});


test('workspace manager rejects persisted metadata paths redirected outside its root', () => {
  const cases = [
    ['id', 'different-workspace'],
    ['dir', path.join(os.tmpdir(), 'open-bot-metadata-outside-dir')],
    ['filesDir', path.join(os.tmpdir(), 'open-bot-metadata-outside-files')],
  ];

  for (const [field, value] of cases) {
    const { root, manager, workspace } = makeWorkspace();
    const metaPath = path.join(workspace.meta.dir, 'workspace.json');
    const stored = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    stored[field] = value;
    fs.writeFileSync(metaPath, JSON.stringify(stored, null, 2) + '\n');

    const reopened = new WorkspaceManager({
      rootDir: path.join(root, 'workspaces'),
      hostBudget: HOST_BUDGET,
    });
    assert.throws(
      () => reopened.get(workspace.id),
      /unknown workspace|invalid|metadata|path/i,
      `tampered ${field} must be rejected before opening a Workspace`,
    );
    assert.equal(reopened.list().some((meta) => meta.id === workspace.id), false);
    assert.equal(manager.destroy(workspace.id), false, 'destroy must not follow tampered metadata paths');
  }
});


test('workspace manager refuses to prepare a workspace through a symlinked id directory', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation requires platform privileges on Windows');
    return;
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-root-symlink-'));
  tempDirs.push(root);
  const workspacesRoot = path.join(root, 'workspaces');
  fs.mkdirSync(workspacesRoot);
  const outside = path.join(root, 'outside');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, path.join(workspacesRoot, 'linked-workspace'), 'dir');

  const manager = new WorkspaceManager({ rootDir: workspacesRoot, hostBudget: HOST_BUDGET });
  assert.throws(
    () => manager.create({ id: 'linked-workspace', backend: 'local' }),
    /symbolic link/,
  );
  assert.deepEqual(fs.readdirSync(outside), []);
});


test('workspace manager refuses to prepare local workspace files beneath a symlinked boxes root', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation requires platform privileges on Windows');
    return;
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-box-root-'));
  tempDirs.push(root);
  const workspacesRoot = path.join(root, 'workspaces');
  fs.mkdirSync(workspacesRoot);
  const outside = path.join(root, 'outside-boxes');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, path.join(workspacesRoot, 'boxes'), 'dir');

  const manager = new WorkspaceManager({ rootDir: workspacesRoot, hostBudget: HOST_BUDGET });
  assert.throws(
    () => manager.create({ id: 'box-root-link', backend: 'local' }),
    /symbolic link/,
  );
  assert.deepEqual(fs.readdirSync(outside), []);
});


test('reopening a persisted container workspace without its runtime fails closed instead of splitting file and exec trees', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-container-reopen-fallback-'));
  tempDirs.push(root);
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
    'the original container workspace data must remain untouched',
  );
  const localFilesDir = path.join(workspacesRoot, 'boxes', 'ws-container-reopen', 'workspace');
  assert.equal(fs.existsSync(localFilesDir), false, 'do not create a second empty execution tree');
});


test('workspace create refuses to adopt an orphaned workspace directory without metadata', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-orphan-'));
  tempDirs.push(root);
  const workspacesRoot = path.join(root, 'workspaces');
  const orphanDir = path.join(workspacesRoot, 'orphaned-id');
  const snapshotsDir = path.join(orphanDir, 'snapshots');
  fs.mkdirSync(snapshotsDir, { recursive: true });
  fs.writeFileSync(path.join(snapshotsDir, 'preserve.txt'), 'orphaned-user-data');

  const manager = new WorkspaceManager({ rootDir: workspacesRoot, hostBudget: HOST_BUDGET });
  assert.throws(
    () => manager.create({ id: 'orphaned-id', backend: 'local' }),
    /workspace "orphaned-id" already exists/,
  );
  assert.equal(
    fs.readFileSync(path.join(snapshotsDir, 'preserve.txt'), 'utf8'),
    'orphaned-user-data',
    'orphaned workspace contents must not be adopted or removed',
  );
});


test('workspace create refuses to adopt an orphaned BotBox directory without workspace metadata', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-orphan-box-'));
  tempDirs.push(root);
  const workspacesRoot = path.join(root, 'workspaces');
  const orphanBoxDir = path.join(workspacesRoot, 'boxes', 'ws-orphan-box', 'workspace');
  fs.mkdirSync(orphanBoxDir, { recursive: true });
  fs.writeFileSync(path.join(orphanBoxDir, 'preserve.txt'), 'orphaned-backend-data');

  const manager = new WorkspaceManager({ rootDir: workspacesRoot, hostBudget: HOST_BUDGET });
  assert.throws(
    () => manager.create({ id: 'orphan-box', backend: 'local' }),
    /workspace "orphan-box" or its backend files already exist/,
  );
  assert.equal(
    fs.readFileSync(path.join(orphanBoxDir, 'preserve.txt'), 'utf8'),
    'orphaned-backend-data',
  );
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
    const { root, workspace } = makeWorkspace();
    const metaPath = path.join(workspace.meta.dir, 'workspace.json');
    const stored = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    mutate(stored);
    fs.writeFileSync(metaPath, JSON.stringify(stored, null, 2) + '\n');

    const reopened = new WorkspaceManager({
      rootDir: path.join(root, 'workspaces'),
      hostBudget: HOST_BUDGET,
    });
    assert.deepEqual(reopened.list(), [], `corrupted ${field} metadata must not be listed`);
    assert.throws(
      () => reopened.get(workspace.id),
      /unknown workspace/,
      `corrupted ${field} metadata must not be opened`,
    );
    assert.equal(
      reopened.destroy(workspace.id),
      false,
      `corrupted ${field} metadata must not be followed or destroyed`,
    );
    assert.equal(fs.existsSync(metaPath), true, `corrupted ${field} user data must remain untouched`);
  }
});


test('snapshot creation rejects a symlinked files root instead of copying external files', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation requires platform privileges on Windows');
    return;
  }

  const { workspace } = makeWorkspace();
  const originalFilesDir = workspace.meta.filesDir;
  const preservedTree = `${originalFilesDir}.preserved`;
  const outside = path.join(path.dirname(workspace.meta.dir), 'outside-files-root');
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, 'external.txt'), 'external-canary');
  fs.renameSync(originalFilesDir, preservedTree);
  fs.symlinkSync(outside, originalFilesDir, 'dir');

  assert.throws(
    () => workspace.createSnapshot('must-not-follow-root-link'),
    /files root must be a regular directory|symbolic link/,
  );
  assert.equal(fs.readFileSync(path.join(outside, 'external.txt'), 'utf8'), 'external-canary');
  assert.deepEqual(
    fs.readdirSync(path.join(workspace.meta.dir, 'snapshots')).filter(name => name.startsWith('snap-')).length,
    1,
    'rejected root symlink must not create a partial snapshot',
  );
  assert.ok(fs.lstatSync(originalFilesDir).isSymbolicLink());
  assert.equal(fs.readFileSync(path.join(preservedTree, 'state.txt'), 'utf8'), 'snapshot-state');
});


test('restore rollback checks backup entries with lstat so dangling symlinks are not mistaken for missing files', () => {
  const source = read('packages/core/src/workspace/snapshot.ts');
  assert.match(source, /function pathEntryExistsIncludingSymlink\(target: string\): boolean/);
  assert.match(source, /fs\.lstatSync\(target\)/);
  assert.match(source, /if \(pathEntryExistsIncludingSymlink\(backupPath\)\)/);
  assert.doesNotMatch(source, /if \(fs\.existsSync\(backupPath\)\)/);
});

test('snapshot creation enforces the same file-count limit as manifest verification', () => {
  const source = read('packages/core/src/workspace/snapshot.ts');
  assert.match(source, /const MAX_SNAPSHOT_FILES = 10_000/);
  assert.match(source, /if \(out\.length >= MAX_SNAPSHOT_FILES\)/);
  assert.match(source, /workspace snapshot exceeds the \$\{MAX_SNAPSHOT_FILES\} file limit/);
  assert.match(source, /const MAX_SNAPSHOT_ENTRIES = 12_000/);
  assert.ok(source.includes('const directory = fs.opendirSync(dir)'));
  assert.ok(source.includes('const entry = directory.readSync()'));
  assert.ok(source.includes('scannedEntries > MAX_SNAPSHOT_ENTRIES'));
  assert.ok(source.includes('directory.closeSync()'));
  assert.ok(source.includes('const stat = fs.lstatSync(full);'));
});

test('snapshot creation rejects more than 10000 files and removes the partial snapshot directory', () => {
  const { workspace, snapshot } = makeWorkspace();
  for (let index = 0; index < 10_001; index += 1) {
    fs.writeFileSync(path.join(workspace.meta.filesDir, `limit-${String(index).padStart(5, '0')}.txt`), '');
  }

  assert.throws(
    () => workspace.createSnapshot('over-limit'),
    /workspace snapshot exceeds the 10000 file limit/,
  );
  assert.deepEqual(
    workspace.listSnapshots().map((entry) => entry.id),
    [snapshot.id],
    'rejected over-limit creation must not leave a partial snapshot visible',
  );
  const snapshotDirs = fs.readdirSync(path.join(workspace.meta.dir, 'snapshots'))
    .filter((entry) => entry.startsWith('snap-'))
    .sort();
  assert.deepEqual(snapshotDirs, [snapshot.id]);
});

test('restore rollback refuses to enumerate a workspace root replaced by a symlink', () => {
  const source = read('packages/core/src/workspace/snapshot.ts');
  assert.match(source, /function clearDirContents\(dir: string\): void/);
  assert.match(source, /initialStat = fs\.lstatSync\(dir\)/);
  assert.match(source, /stat\.dev === initialStat\.dev/);
  assert.match(source, /stat\.ino === initialStat\.ino/);
  assert.ok(source.includes('const directory = fs.opendirSync(dir);'));
  assert.ok(source.includes('const entry = directory.readSync();'));
  assert.ok(source.includes('if (!isOriginalDirectory(fs.lstatSync(dir)))'));
  assert.ok(source.includes('fs.rmSync(path.join(dir, entry), { recursive: true, force: true })'));
  assert.match(source, /workspace restore rollback root is no longer a regular directory/);
  assert.ok(source.includes('if (backupComplete) {'));
  assert.ok(source.includes('assertWorkspaceFilesRoot(meta);\n            clearDirContents(filesDir);'));
  assert.match(source, /function assertWorkspaceFilesRoot\(meta: WorkspaceMeta\): void/);
  assert.ok(source.includes("assertWorkspaceFilesRoot(meta);\n          fs.renameSync(path.join(filesDir, entry),"));
  assert.ok(source.includes("assertWorkspaceFilesRoot(meta);\n              fs.renameSync(backupPath, path.join(filesDir, backupEntry));"));

});

test('restore preserves the original backup if its workspace root becomes a symlink during rollback', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation requires platform privileges on Windows');
    return;
  }

  const { root, workspace, snapshot } = makeWorkspace();
  workspace.writeFile('second.txt', 'second-original');
  const filesDir = workspace.meta.filesDir;
  const detachedFilesDir = `${filesDir}.detached`;
  const outside = path.join(root, 'outside-during-rollback');
  fs.mkdirSync(outside);
  const canary = path.join(outside, 'must-not-be-cleared.txt');
  fs.writeFileSync(canary, 'outside-canary', 'utf8');

  const originalCopyFileSync = fsDefault.copyFileSync;
  let swapped = false;
  try {
    fsDefault.copyFileSync = (source, destination, mode) => {
      if (!swapped && String(source).includes(path.join('snapshots', snapshot.id, 'files'))) {
        fs.renameSync(filesDir, detachedFilesDir);
        fs.symlinkSync(outside, filesDir, 'dir');
        swapped = true;
        throw new Error('simulated workspace root replacement during restore');
      }
      return originalCopyFileSync(source, destination, mode);
    };
    syncBuiltinESMExports();

    assert.throws(
      () => workspace.restoreSnapshot(snapshot.id),
      /restore failed and rollback was incomplete; backup preserved at /,
    );
  } finally {
    fsDefault.copyFileSync = originalCopyFileSync;
    syncBuiltinESMExports();
  }

  assert.equal(swapped, true, 'the test must replace the workspace root during the copy operation');
  assert.ok(fs.lstatSync(filesDir).isSymbolicLink());
  assert.equal(fs.readFileSync(canary, 'utf8'), 'outside-canary');

  const backupDirs = fs.readdirSync(workspace.meta.dir)
    .filter((entry) => entry.startsWith('.restore-backup-'));
  assert.equal(backupDirs.length, 1, 'rollback must preserve the backup directory');
  const backupDir = path.join(workspace.meta.dir, backupDirs[0]);
  assert.equal(fs.readFileSync(path.join(backupDir, 'state.txt'), 'utf8'), 'snapshot-state');
  assert.equal(fs.readFileSync(path.join(backupDir, 'second.txt'), 'utf8'), 'second-original');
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

test('partial restore backup revalidates the workspace root before each move and preserves outside canaries', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation requires platform privileges on Windows');
    return;
  }

  const { root, workspace, snapshot } = makeWorkspace();
  workspace.writeFile('second.txt', 'second-original');
  const filesDir = workspace.meta.filesDir;
  const originalNames = fs.readdirSync(filesDir);
  assert.equal(originalNames.length, 2);
  const originalContents = new Map(originalNames.map((name) => [
    name,
    fs.readFileSync(path.join(filesDir, name), 'utf8'),
  ]));

  const detachedFilesDir = `${filesDir}.detached`;
  const outside = path.join(root, 'outside-partial-backup');
  fs.mkdirSync(outside);
  for (const name of originalNames) {
    fs.writeFileSync(path.join(outside, name), `outside-canary:${name}`, 'utf8');
  }

  const originalRenameSync = fsDefault.renameSync;
  let swapped = false;
  let movedEntry;
  try {
    fsDefault.renameSync = (source, destination) => {
      const result = originalRenameSync(source, destination);
      const sourcePath = path.resolve(String(source));
      const filesRoot = path.resolve(filesDir) + path.sep;
      const destinationPath = path.resolve(String(destination));
      if (
        !swapped &&
        sourcePath.startsWith(filesRoot) &&
        path.basename(path.dirname(destinationPath)).startsWith('.restore-backup-')
      ) {
        movedEntry = path.basename(sourcePath);
        originalRenameSync(filesDir, detachedFilesDir);
        fs.symlinkSync(outside, filesDir, 'dir');
        swapped = true;
      }
      return result;
    };
    syncBuiltinESMExports();

    assert.throws(
      () => workspace.restoreSnapshot(snapshot.id),
      /restore failed and rollback was incomplete; backup preserved at /,
    );
  } finally {
    fsDefault.renameSync = originalRenameSync;
    syncBuiltinESMExports();
  }

  assert.equal(swapped, true, 'the test must replace filesDir after the first backup move');
  assert.ok(fs.lstatSync(filesDir).isSymbolicLink());
  assert.ok(originalNames.includes(movedEntry));
  assert.equal(
    fs.readFileSync(path.join(outside, movedEntry), 'utf8'),
    `outside-canary:${movedEntry}`,
    'the next external entry must not be moved through the replaced files root',
  );

  const backupDirs = fs.readdirSync(workspace.meta.dir)
    .filter((entry) => entry.startsWith('.restore-backup-'));
  assert.equal(backupDirs.length, 1, 'an incomplete rollback must preserve the backup directory');
  const backupDir = path.join(workspace.meta.dir, backupDirs[0]);
  assert.equal(
    fs.readFileSync(path.join(backupDir, movedEntry), 'utf8'),
    originalContents.get(movedEntry),
    'the first original entry must remain safely stored in the backup',
  );

  for (const name of originalNames.filter((entry) => entry !== movedEntry)) {
    assert.equal(
      fs.readFileSync(path.join(detachedFilesDir, name), 'utf8'),
      originalContents.get(name),
      'entries not yet moved must remain in the detached original workspace',
    );
    assert.equal(
      fs.readFileSync(path.join(outside, name), 'utf8'),
      `outside-canary:${name}`,
      'external canary entries must remain untouched',
    );
  }
});

test('snapshot create and restore reject a stale files directory whose backend parent becomes a symlink', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation requires platform privileges on Windows');
    return;
  }

  const { root, workspace, snapshot } = makeWorkspace();
  const managerRoot = path.dirname(workspace.meta.dir);
  const boxesDir = path.join(managerRoot, 'boxes');
  const preservedBoxes = path.join(managerRoot, 'boxes-preserved');
  const outside = path.join(root, 'outside-boxes-parent');
  fs.mkdirSync(outside);
  const canary = path.join(outside, 'must-not-be-snapshotted-or-overwritten.txt');
  fs.writeFileSync(canary, 'outside-parent-canary', 'utf8');

  fs.renameSync(boxesDir, preservedBoxes);
  fs.symlinkSync(outside, boxesDir, 'dir');

  assert.throws(
    () => workspace.createSnapshot('after-parent-redirect'),
    /workspace files directory contains a symbolic link/,
  );
  assert.throws(
    () => workspace.restoreSnapshot(snapshot.id),
    /workspace files directory contains a symbolic link/,
  );
  assert.equal(fs.readFileSync(canary, 'utf8'), 'outside-parent-canary');
  assert.equal(
    fs.readFileSync(path.join(preservedBoxes, 'ws-snapshot-path-test', 'workspace', 'state.txt'), 'utf8'),
    'snapshot-state',
  );
  assert.ok(fs.lstatSync(boxesDir).isSymbolicLink());
});

test('snapshot list and delete reject a stale workspace handle whose metadata directory becomes a symlink', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation requires platform privileges on Windows');
    return;
  }

  const { root, workspace, snapshot } = makeWorkspace();
  const workspaceDir = workspace.meta.dir;
  const originalSnapshotMeta = fs.readFileSync(
    path.join(workspaceDir, 'snapshots', snapshot.id, 'snapshot.json'),
    'utf8',
  );
  const preservedWorkspaceDir = `${workspaceDir}.preserved`;
  const outside = path.join(root, 'outside-workspace-snapshots');
  const externalSnapshotDir = path.join(outside, 'snapshots', snapshot.id);
  fs.mkdirSync(externalSnapshotDir, { recursive: true });
  const canary = path.join(externalSnapshotDir, 'must-not-be-deleted.txt');
  fs.writeFileSync(canary, 'external-snapshot-canary', 'utf8');

  fs.renameSync(workspaceDir, preservedWorkspaceDir);
  fs.symlinkSync(outside, workspaceDir, 'dir');

  assert.throws(() => workspace.listSnapshots(), /workspace snapshot directory contains a symbolic link/);
  assert.throws(() => workspace.deleteSnapshot(snapshot.id), /workspace snapshot directory contains a symbolic link/);
  assert.equal(fs.readFileSync(canary, 'utf8'), 'external-snapshot-canary');
  assert.equal(
    fs.readFileSync(path.join(preservedWorkspaceDir, 'snapshots', snapshot.id, 'snapshot.json'), 'utf8'),
    originalSnapshotMeta,
  );
  assert.ok(fs.lstatSync(workspaceDir).isSymbolicLink());
});

test('snapshot lifecycle revalidates manager-owned roots before reads, writes, rollback and deletion', () => {
  const source = read('packages/core/src/workspace/snapshot.ts');
  assert.match(source, /function assertWorkspaceDirectory\(meta: WorkspaceMeta\): void/);
  assert.match(source, /function assertWorkspaceFilesRoot\(meta: WorkspaceMeta\): void/);
  assert.ok(source.includes('assertNoSymlinkComponents(path.dirname(meta.dir), meta.dir'));
  assert.ok(source.includes('assertNoSymlinkComponents(path.dirname(meta.dir), meta.filesDir'));

  const createStart = source.indexOf('create(meta: WorkspaceMeta, name?: string)');
  const listStart = source.indexOf('list(meta: WorkspaceMeta): WorkspaceSnapshotMeta[]');
  const getStart = source.indexOf('get(meta: WorkspaceMeta, snapshotId: string)');
  const restoreStart = source.indexOf('restore(meta: WorkspaceMeta, snapshotId: string)');
  const deleteStart = source.indexOf('delete(meta: WorkspaceMeta, snapshotId: string)');
  assert.ok(createStart >= 0 && source.indexOf('assertWorkspaceFilesRoot(meta);', createStart) < listStart);
  assert.ok(listStart >= 0 && source.indexOf('assertWorkspaceDirectory(meta);', listStart) < getStart);
  assert.ok(getStart >= 0 && source.indexOf('assertWorkspaceDirectory(meta);', getStart) < restoreStart);
  assert.ok(restoreStart >= 0 && source.indexOf('assertWorkspaceFilesRoot(meta);', restoreStart) < deleteStart);
  assert.ok(deleteStart >= 0 && source.indexOf('assertWorkspaceDirectory(meta);', deleteStart) > deleteStart);
  assert.match(source, /finally\s*\{[\s\S]*?assertWorkspaceFilesRoot\(meta\);[\s\S]*?fs\.rmSync\(safeBackupDir/);
});

test('snapshot creation refuses to scan more than 12000 total directory entries', () => {
  const { workspace, snapshot } = makeWorkspace();
  for (let index = 0; index < 12_001; index += 1) {
    fs.mkdirSync(path.join(workspace.filesDir, `empty-dir-${String(index).padStart(5, '0')}`));
  }

  assert.throws(
    () => workspace.createSnapshot('over-scan-budget'),
    /workspace snapshot exceeds the 12000 scanned-entry limit/,
  );
  assert.deepEqual(
    workspace.listSnapshots().map((entry) => entry.id),
    [snapshot.id],
    'scan-budget rejection must not leave a partial snapshot visible',
  );
  const snapshotDirs = fs.readdirSync(path.join(workspace.meta.dir, 'snapshots'))
    .filter((entry) => entry.startsWith('snap-'))
    .sort();
  assert.deepEqual(snapshotDirs, [snapshot.id]);
});


test('snapshot restore rejects canonically equivalent Unicode paths on macOS', { skip: process.platform !== 'darwin' }, () => {
  const { workspace, snapshot } = makeWorkspace();
  workspace.writeFile('state.txt', 'live-state');

  // APFS's default normalization-insensitive behavior treats these two
  // canonical forms as the same destination even though JS strings differ.
  writeManifest(workspace, snapshot, (manifest) => {
    manifest[0].relPath = 'caf\u00e9.txt';
    manifest.push({ ...manifest[0], relPath: 'cafe\u0301.txt' });
  });

  const store = new WorkspaceSnapshotStore();
  const verified = store.verify(workspace.meta, snapshot.id);
  assert.equal(verified.ok, false);
  assert.match(verified.problems.join('; '), /duplicate path/);
  assert.throws(() => workspace.restoreSnapshot(snapshot.id), /duplicate path/);
  assert.equal(
    workspace.readFile('state.txt'),
    'live-state',
    'rejected normalization collision must leave workspace data unchanged',
  );
});


test('snapshot restore rejects case-insensitive path collisions on Windows and macOS', { skip: process.platform !== 'win32' && process.platform !== 'darwin' }, () => {
  const { workspace, snapshot } = makeWorkspace();
  workspace.writeFile('state.txt', 'live-state');

  // Windows and default macOS volumes commonly compare path components
  // case-insensitively. A validly re-hashed manifest must still reject aliases.
  writeManifest(workspace, snapshot, (manifest) => {
    manifest[0].relPath = 'Readme.txt';
    manifest.push({ ...manifest[0], relPath: 'README.txt' });
  });

  const store = new WorkspaceSnapshotStore();
  const verified = store.verify(workspace.meta, snapshot.id);
  assert.equal(verified.ok, false);
  assert.match(verified.problems.join('; '), /duplicate path/);
  assert.throws(() => workspace.restoreSnapshot(snapshot.id), /duplicate path/);
  assert.equal(
    workspace.readFile('state.txt'),
    'live-state',
    'rejected case collision must leave workspace data unchanged',
  );
});


test('snapshot restore rejects Windows device names, ADS and normalized path segments', { skip: process.platform !== 'win32' }, () => {
  const unsafeSegments = [
    'CON',
    'con.txt',
    'NUL',
    'COM1.log',
    'LPT9',
    'CONIN$',
    'CONOUT$',
    'trailing.',
    'trailing ',
    'file.txt:stream',
    'name<bad>.txt',
    'pipe|name',
  ];

  for (const unsafeSegment of unsafeSegments) {
    const { workspace, snapshot } = makeWorkspace();
    workspace.writeFile('state.txt', 'live-state');
    writeManifest(workspace, snapshot, (manifest) => {
      manifest[0].relPath = `nested/${unsafeSegment}`;
    });

    const store = new WorkspaceSnapshotStore();
    const verified = store.verify(workspace.meta, snapshot.id);
    assert.equal(verified.ok, false, `expected verification to reject ${unsafeSegment}`);
    assert.match(verified.problems.join('; '), /unsafe Windows path segment/);
    assert.throws(
      () => workspace.restoreSnapshot(snapshot.id),
      /unsafe Windows path segment/,
      `expected restore to reject ${unsafeSegment}`,
    );
    assert.equal(
      workspace.readFile('state.txt'),
      'live-state',
      `rejected Windows path ${unsafeSegment} must not alter live workspace data`,
    );
  }
});


test('snapshot restore refuses a manager root replaced with a symlink or junction', () => {
  const { root, manager, workspace, snapshot } = makeWorkspace();
  const managerRoot = manager.rootDir;
  const redirectedRoot = path.join(root, 'redirected-workspaces');
  const archivedRoot = path.join(root, 'archived-workspaces');

  // Keep a valid copy of metadata, snapshots and backend files behind the
  // replacement symlink so a check that follows the root would reach it.
  fs.cpSync(managerRoot, redirectedRoot, { recursive: true });
  fs.renameSync(managerRoot, archivedRoot);
  fs.symlinkSync(redirectedRoot, managerRoot, process.platform === 'win32' ? 'junction' : 'dir');

  const relativeFilesDir = path.relative(managerRoot, workspace.meta.filesDir);
  const redirectedFilesDir = path.join(redirectedRoot, relativeFilesDir);
  const canary = path.join(redirectedFilesDir, 'outside-root-canary.txt');
  fs.writeFileSync(canary, 'must-remain-unchanged');

  const verification = new WorkspaceSnapshotStore().verify(workspace.meta, snapshot.id);
  assert.equal(verification.ok, false);
  assert.match(verification.problems.join('; '), /workspace snapshot directory root is not a regular directory/);
  assert.throws(
    () => workspace.listSnapshots(),
    /workspace snapshot directory root is not a regular directory/,
  );
  assert.throws(
    () => workspace.createSnapshot('must-not-follow-root-symlink'),
    /workspace snapshot directory root is not a regular directory/,
  );
  assert.throws(
    () => workspace.restoreSnapshot(snapshot.id),
    /workspace snapshot directory root is not a regular directory/,
  );
  assert.equal(fs.readFileSync(canary, 'utf8'), 'must-remain-unchanged');

  assert.throws(
    () => manager.get(workspace.id),
    /unknown workspace/,
    'an existing manager must not reopen metadata through a redirected root',
  );
  assert.equal(fs.readFileSync(canary, 'utf8'), 'must-remain-unchanged');

  assert.throws(
    () => new WorkspaceManager({ rootDir: managerRoot, hostBudget: HOST_BUDGET }),
    /workspace manager root must be a regular directory/,
  );
  assert.equal(fs.readFileSync(canary, 'utf8'), 'must-remain-unchanged');
});


test('local Workspace.exec requires filesystem isolation and does not accept unshare-only namespaces', () => {
  const localBackend = read('packages/core/src/workspace/local.ts');
  const botBox = read('packages/core/src/sandbox/box.ts');

  assert.match(localBackend, /requireIsolation:\s*true/);
  const unshareStart = botBox.indexOf("if (kind === 'unshare' && process.platform === 'linux')");
  const sandboxExecStart = botBox.indexOf("if (kind === 'sandbox-exec'", unshareStart);
  assert.ok(unshareStart >= 0 && sandboxExecStart > unshareStart);
  const unshareBlock = botBox.slice(unshareStart, sandboxExecStart);
  assert.match(unshareBlock, /isolated:\s*false/);
  assert.match(unshareBlock, /no mount\/filesystem isolation/);
});


test('restore rollback does not enumerate or remove an outside directory swapped in after the rollback root check', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation requires platform privileges on Windows');
    return;
  }

  const { root, workspace, snapshot } = makeWorkspace();
  workspace.writeFile('second.txt', 'second-original');
  const filesDir = workspace.meta.filesDir;
  const originalNames = fs.readdirSync(filesDir).sort();
  assert.equal(originalNames.length, 2);

  const snapshotFilesDir = path.join(
    workspace.meta.dir,
    'snapshots',
    snapshot.id,
    'files',
  );
  const detachedFilesDir = `${filesDir}.detached-before-rollback-cleanup`;
  const outside = path.join(root, 'outside-rollback-cleanup');
  fs.mkdirSync(outside);
  const canary = path.join(outside, 'outside-canary.txt');
  fs.writeFileSync(canary, 'must-not-be-enumerated-or-deleted', 'utf8');

  const originalCopyFileSync = fsDefault.copyFileSync;
  const originalOpendirSync = fsDefault.opendirSync;
  let swapped = false;

  try {
    // Force failure only after restore has moved every original file into its
    // exclusive backup, so the catch path must invoke clearDirContents().
    fsDefault.copyFileSync = (source, destination, mode) => {
      const sourcePath = path.resolve(String(source));
      if (sourcePath.startsWith(path.resolve(snapshotFilesDir) + path.sep)) {
        throw new Error('injected snapshot restore copy failure');
      }
      return originalCopyFileSync(source, destination, mode);
    };

    // Open the genuine rollback directory, then replace its pathname before
    // clearDirContents can validate/enumerate it. The returned handle still
    // refers to the original directory; the path now points at an outside
    // symlink and must be rejected before any external entry is read/deleted.
    fsDefault.opendirSync = (directory, options) => {
      const handle = originalOpendirSync(directory, options);
      if (!swapped && path.resolve(String(directory)) === path.resolve(filesDir)) {
        fsDefault.renameSync(filesDir, detachedFilesDir);
        fsDefault.symlinkSync(outside, filesDir, 'dir');
        swapped = true;
      }
      return handle;
    };
    syncBuiltinESMExports();

    assert.throws(
      () => workspace.restoreSnapshot(snapshot.id),
      /restore failed and rollback was incomplete; backup preserved at /,
    );
  } finally {
    fsDefault.copyFileSync = originalCopyFileSync;
    fsDefault.opendirSync = originalOpendirSync;
    syncBuiltinESMExports();
  }

  assert.equal(swapped, true, 'the test must replace filesDir after the rollback directory is opened');
  assert.ok(fs.lstatSync(filesDir).isSymbolicLink());
  assert.equal(
    fs.readFileSync(canary, 'utf8'),
    'must-not-be-enumerated-or-deleted',
    'the outside canary must remain byte-for-byte unchanged',
  );

  const backupDirs = fs.readdirSync(workspace.meta.dir)
    .filter((entry) => entry.startsWith('.restore-backup-'));
  assert.equal(backupDirs.length, 1, 'incomplete rollback must preserve the only copy of original workspace files');
  const backupDir = path.join(workspace.meta.dir, backupDirs[0]);
  assert.equal(fs.readFileSync(path.join(backupDir, 'state.txt'), 'utf8'), 'snapshot-state');
  assert.equal(fs.readFileSync(path.join(backupDir, 'second.txt'), 'utf8'), 'second-original');
  assert.equal(fs.readdirSync(detachedFilesDir).length, 0, 'the opened original rollback directory was empty after backup');
});


test('snapshot creation does not enumerate an outside directory swapped in after opening the files root', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation requires platform privileges on Windows');
    return;
  }

  const { root, workspace, snapshot } = makeWorkspace();
  const filesDir = workspace.meta.filesDir;
  const detachedFilesDir = `${filesDir}.detached-before-snapshot-scan`;
  const outside = path.join(root, 'outside-snapshot-scan');
  fs.mkdirSync(outside);
  const canary = path.join(outside, 'outside-canary.txt');
  fs.writeFileSync(canary, 'must-not-be-enumerated-or-copied', 'utf8');

  const originalOpendirSync = fsDefault.opendirSync;
  let swapped = false;
  try {
    // Open the genuine workspace files directory, then replace its pathname
    // before walkFiles performs its first read. The opened handle must not be
    // used to bless a path which now points at an outside symlink.
    fsDefault.opendirSync = (directory, options) => {
      const handle = originalOpendirSync(directory, options);
      if (!swapped && path.resolve(String(directory)) === path.resolve(filesDir)) {
        fsDefault.renameSync(filesDir, detachedFilesDir);
        fsDefault.symlinkSync(outside, filesDir, 'dir');
        swapped = true;
      }
      return handle;
    };
    syncBuiltinESMExports();

    assert.throws(
      () => workspace.createSnapshot('must-not-follow-replaced-files-root'),
      /workspace snapshot directory changed while opening scan/,
    );
  } finally {
    fsDefault.opendirSync = originalOpendirSync;
    syncBuiltinESMExports();
  }

  assert.equal(swapped, true, 'the test must replace the workspace files root after opendir returns');
  assert.ok(fs.lstatSync(filesDir).isSymbolicLink());
  assert.equal(
    fs.readFileSync(canary, 'utf8'),
    'must-not-be-enumerated-or-copied',
    'the external canary must remain byte-for-byte unchanged',
  );
  assert.deepEqual(
    fs.readdirSync(path.join(workspace.meta.dir, 'snapshots'))
      .filter((entry) => entry.startsWith('snap-'))
      .sort(),
    [snapshot.id],
    'a rejected scan must not leave a partial snapshot directory',
  );
  assert.equal(
    fs.readFileSync(path.join(detachedFilesDir, 'state.txt'), 'utf8'),
    'snapshot-state',
    'the original workspace data remains in the detached directory',
  );
});


test('restore rollback revalidates directory identity after lstat and before opening enumeration', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation requires platform privileges on Windows');
    return;
  }

  const { root, workspace, snapshot } = makeWorkspace();
  workspace.writeFile('second.txt', 'second-original');
  const filesDir = workspace.meta.filesDir;
  const detachedFilesDir = `${filesDir}.detached`;
  const outside = path.join(root, 'outside-before-enumeration');
  fs.mkdirSync(outside);
  const canary = path.join(outside, 'must-not-be-enumerated-or-cleared.txt');
  fs.writeFileSync(canary, 'outside-canary', 'utf8');

  const originalCopyFileSync = fsDefault.copyFileSync;
  const originalLstatSync = fsDefault.lstatSync;
  const originalOpenDirSync = fsDefault.opendirSync;
  let copyFailed = false;
  let filesRootLstatCount = 0;
  let swapped = false;
  let openedExternalDirectory = false;
  let externalDirectoryRead = false;

  try {
    fsDefault.copyFileSync = (source, destination, mode) => {
      if (!copyFailed && String(source).includes(path.join('snapshots', snapshot.id, 'files'))) {
        copyFailed = true;
        throw new Error('force restore into rollback directory cleanup');
      }
      return originalCopyFileSync(source, destination, mode);
    };
    fsDefault.lstatSync = (target, options) => {
      const stat = originalLstatSync(target, options);
      if (copyFailed && path.resolve(String(target)) === path.resolve(filesDir)) {
        filesRootLstatCount += 1;
        // Two checks belong to assertWorkspaceFilesRoot() in restore's catch
        // path. The third is clearDirContents()' initial lstat; replace the
        // pathname immediately after it returns, before opendirSync().
        if (filesRootLstatCount === 3 && !swapped) {
          fs.renameSync(filesDir, detachedFilesDir);
          fs.symlinkSync(outside, filesDir, 'dir');
          swapped = true;
        }
      }
      return stat;
    };
    fsDefault.opendirSync = (target, options) => {
      const directory = originalOpenDirSync(target, options);
      if (swapped && path.resolve(String(target)) === path.resolve(filesDir)) {
        openedExternalDirectory = true;
        const originalReadSync = directory.readSync.bind(directory);
        directory.readSync = (...args) => {
          externalDirectoryRead = true;
          return originalReadSync(...args);
        };
      }
      return directory;
    };
    syncBuiltinESMExports();

    assert.throws(
      () => workspace.restoreSnapshot(snapshot.id),
      /restore failed and rollback was incomplete; backup preserved at /,
    );
  } finally {
    fsDefault.copyFileSync = originalCopyFileSync;
    fsDefault.lstatSync = originalLstatSync;
    fsDefault.opendirSync = originalOpenDirSync;
    syncBuiltinESMExports();
  }

  assert.equal(copyFailed, true, 'the restore copy must enter rollback after backup is complete');
  assert.equal(filesRootLstatCount >= 4, true, 'the test must reach the identity recheck after opendir');
  assert.equal(swapped, true, 'the workspace root must be replaced after lstat returns');
  assert.equal(openedExternalDirectory, true, 'opendir must encounter the replacement symlink target');
  assert.equal(externalDirectoryRead, false, 'the opened external directory must be rejected before any entry is read');
  assert.ok(fs.lstatSync(filesDir).isSymbolicLink());
  assert.equal(fs.readFileSync(canary, 'utf8'), 'outside-canary');

  const backupDirs = fs.readdirSync(workspace.meta.dir)
    .filter((entry) => entry.startsWith('.restore-backup-'));
  assert.equal(backupDirs.length, 1, 'rollback must preserve the backup after detecting the path swap');
  const backupDir = path.join(workspace.meta.dir, backupDirs[0]);
  assert.equal(fs.readFileSync(path.join(backupDir, 'state.txt'), 'utf8'), 'snapshot-state');
  assert.equal(fs.readFileSync(path.join(backupDir, 'second.txt'), 'utf8'), 'second-original');
  assert.deepEqual(fs.readdirSync(detachedFilesDir), [], 'the original files were already secured in the rollback backup');
});
