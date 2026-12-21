/**
 * Workspace snapshot manifest path-confinement regressions.
 *
 * Run after building @open-bot/core:
 *   npm run build --workspace=@open-bot/core
 *   node --test tests/workspace-snapshot-path-confinement-v1.test.mjs
 */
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
const HOST_BUDGET = {
  cpuCores: 8,
  ramBytes: 8 * 1024 ** 3,
  diskBytes: 20 * 1024 ** 3,
};

function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-snapshot-confinement-'));
  tempDirs.push(root);
  const manager = new WorkspaceManager({
    rootDir: path.join(root, 'workspaces'),
    hostBudget: HOST_BUDGET,
  });
  const workspace = manager.create({ id: 'snapshot-confinement-test', backend: 'local' });
  workspace.writeFile('state.txt', 'snapshot-state');
  const snapshot = workspace.createSnapshot('before');
  return { root, workspace, snapshot };
}

function updateManifest(workspace, snapshot, mutate) {
  const directory = path.join(workspace.meta.dir, 'snapshots', snapshot.id);
  const manifestPath = path.join(directory, 'manifest.json');
  const metadataPath = path.join(directory, 'snapshot.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  mutate(manifest);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  metadata.fileCount = manifest.length;
  metadata.totalBytes = manifest.reduce((sum, entry) => sum + entry.sizeBytes, 0);
  metadata.manifestSha256 = crypto.createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
  fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2) + '\n');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

test('snapshot rejects a modified manifest whose stored digest was not updated', () => {
  const { workspace, snapshot } = makeWorkspace();
  workspace.writeFile('state.txt', 'live-state');
  const manifestPath = path.join(workspace.meta.dir, 'snapshots', snapshot.id, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest[0].sha256 = '0'.repeat(64);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

  const store = new WorkspaceSnapshotStore();
  const verification = store.verify(workspace.meta, snapshot.id);
  assert.equal(verification.ok, false);
  assert.match(verification.problems.join('; '), /manifest integrity check failed/);
  assert.throws(() => workspace.restoreSnapshot(snapshot.id), /manifest integrity check failed/);
  assert.equal(workspace.readFile('state.txt'), 'live-state');
});

test('snapshot refuses traversal manifest paths even when an attacker recomputes the manifest digest', () => {
  const { root, workspace, snapshot } = makeWorkspace();
  workspace.writeFile('state.txt', 'live-state');
  const canary = path.join(root, 'outside-canary.txt');
  fs.writeFileSync(canary, 'must-remain-unchanged');
  const snapshotFiles = path.join(workspace.meta.dir, 'snapshots', snapshot.id, 'files');
  const escape = path.relative(snapshotFiles, canary).split(path.sep).join('/');
  assert.match(escape, /(^|\/)\.\.($|\/)/);

  updateManifest(workspace, snapshot, (manifest) => {
    manifest[0].relPath = escape;
    manifest[0].sizeBytes = fs.statSync(canary).size;
    manifest[0].sha256 = crypto.createHash('sha256').update(fs.readFileSync(canary)).digest('hex');
  });

  const store = new WorkspaceSnapshotStore();
  const verification = store.verify(workspace.meta, snapshot.id);
  assert.equal(verification.ok, false);
  assert.match(verification.problems.join('; '), /escapes|unsafe relative path/);
  assert.throws(() => workspace.restoreSnapshot(snapshot.id), /escapes|unsafe relative path/);
  assert.equal(fs.readFileSync(canary, 'utf8'), 'must-remain-unchanged');
  assert.equal(workspace.readFile('state.txt'), 'live-state');
});

test('snapshot rejects absolute, Windows drive-qualified, backslash and duplicate paths', () => {
  const cases = [
    '/tmp/outside.txt',
    'C:/Windows/win.ini',
    '..\\..\\outside.txt',
    'nested/../outside.txt',
  ];
  for (const unsafePath of cases) {
    const { workspace, snapshot } = makeWorkspace();
    workspace.writeFile('state.txt', 'live-state');
    updateManifest(workspace, snapshot, (manifest) => {
      manifest[0].relPath = unsafePath;
    });
    const verified = new WorkspaceSnapshotStore().verify(workspace.meta, snapshot.id);
    assert.equal(verified.ok, false, unsafePath);
    assert.throws(
      () => workspace.restoreSnapshot(snapshot.id),
      /unsafe relative path|escapes/,
      unsafePath,
    );
    assert.equal(workspace.readFile('state.txt'), 'live-state');
  }

  const { workspace, snapshot } = makeWorkspace();
  workspace.writeFile('state.txt', 'live-state');
  updateManifest(workspace, snapshot, (manifest) => manifest.push({ ...manifest[0] }));
  const verified = new WorkspaceSnapshotStore().verify(workspace.meta, snapshot.id);
  assert.equal(verified.ok, false);
  assert.match(verified.problems.join('; '), /duplicate|conflicting path/);
  assert.throws(() => workspace.restoreSnapshot(snapshot.id), /duplicate|conflicting path/);
  assert.equal(workspace.readFile('state.txt'), 'live-state');
});

test('snapshot rejects file-parent conflicts and platform-specific path aliases', () => {
  {
    const { workspace, snapshot } = makeWorkspace();
    updateManifest(workspace, snapshot, (manifest) => {
      manifest.push({ ...manifest[0], relPath: 'state.txt/child.txt' });
    });
    const verified = new WorkspaceSnapshotStore().verify(workspace.meta, snapshot.id);
    assert.equal(verified.ok, false);
    assert.match(verified.problems.join('; '), /conflicts with a file parent/);
  }

  if (process.platform === 'win32' || process.platform === 'darwin') {
    const { workspace, snapshot } = makeWorkspace();
    updateManifest(workspace, snapshot, (manifest) => {
      manifest[0].relPath = 'State.txt';
      manifest.push({ ...manifest[0], relPath: 'state.txt' });
    });
    const verified = new WorkspaceSnapshotStore().verify(workspace.meta, snapshot.id);
    assert.equal(verified.ok, false);
    assert.match(verified.problems.join('; '), /duplicate|conflicting path/);
  }

  if (process.platform === 'darwin') {
    const { workspace, snapshot } = makeWorkspace();
    updateManifest(workspace, snapshot, (manifest) => {
      manifest[0].relPath = 'é.txt';
      manifest.push({ ...manifest[0], relPath: 'e\\u0301.txt' });
    });
    const verified = new WorkspaceSnapshotStore().verify(workspace.meta, snapshot.id);
    assert.equal(verified.ok, false);
    assert.match(verified.problems.join('; '), /duplicate|conflicting path/);
  }

  if (process.platform === 'win32') {
    for (const unsafePath of ['state.txt:secret', 'NUL.txt', 'COM1.log', 'trailing.', 'trailing ']) {
      const { workspace, snapshot } = makeWorkspace();
      updateManifest(workspace, snapshot, (manifest) => {
        manifest[0].relPath = unsafePath;
      });
      const verified = new WorkspaceSnapshotStore().verify(workspace.meta, snapshot.id);
      assert.equal(verified.ok, false, unsafePath);
      assert.match(verified.problems.join('; '), /unsafe Windows path segment/);
    }
  }
});

test('snapshot verification and restore reject symlinked source or destination files', (t) => {
  if (process.platform === 'win32') {
    t.skip('creating filesystem symlinks may require elevated privileges on Windows');
    return;
  }
  {
    const { root, workspace, snapshot } = makeWorkspace();
    const canary = path.join(root, 'source-canary.txt');
    fs.writeFileSync(canary, 'external-source');
    const source = path.join(workspace.meta.dir, 'snapshots', snapshot.id, 'files', 'state.txt');
    fs.rmSync(source);
    fs.symlinkSync(canary, source);

    const verified = new WorkspaceSnapshotStore().verify(workspace.meta, snapshot.id);
    assert.equal(verified.ok, false);
    assert.match(verified.problems.join('; '), /symbolic link|symlink/);
    assert.throws(() => workspace.restoreSnapshot(snapshot.id), /symbolic link|symlink/);
    assert.equal(fs.readFileSync(canary, 'utf8'), 'external-source');
    assert.equal(workspace.readFile('state.txt'), 'snapshot-state');
  }
  {
    const { root, workspace, snapshot } = makeWorkspace();
    const canary = path.join(root, 'destination-canary.txt');
    fs.writeFileSync(canary, 'external-destination');
    const destination = path.join(workspace.meta.filesDir, 'state.txt');
    fs.rmSync(destination);
    fs.symlinkSync(canary, destination);

    const verified = new WorkspaceSnapshotStore().verify(workspace.meta, snapshot.id);
    assert.equal(verified.ok, false);
    assert.match(verified.problems.join('; '), /symbolic link|symlink/);
    assert.throws(() => workspace.restoreSnapshot(snapshot.id), /symbolic link|symlink/);
    assert.equal(fs.readFileSync(canary, 'utf8'), 'external-destination');
    assert.ok(fs.lstatSync(destination).isSymbolicLink());
  }
});

test('snapshot lookup and delete reject malformed snapshot IDs without touching external files', () => {
  const { root, workspace } = makeWorkspace();
  const canary = path.join(root, 'delete-canary.txt');
  fs.writeFileSync(canary, 'must-remain-unchanged');
  const store = new WorkspaceSnapshotStore();

  assert.throws(() => store.get(workspace.meta, '../../delete-canary.txt'), /unknown snapshot/);
  assert.equal(store.delete(workspace.meta, '../../delete-canary.txt'), false);
  assert.equal(fs.readFileSync(canary, 'utf8'), 'must-remain-unchanged');
});

test('valid snapshots still verify, restore and preserve the original snapshot metadata', () => {
  const { workspace, snapshot } = makeWorkspace();
  workspace.writeFile('state.txt', 'changed-state');
  const store = new WorkspaceSnapshotStore();

  assert.equal(store.verify(workspace.meta, snapshot.id).ok, true);
  const restored = workspace.restoreSnapshot(snapshot.id);
  assert.equal(restored.id, snapshot.id);
  assert.equal(workspace.readFile('state.txt'), 'snapshot-state');
});


test('snapshot creation refuses a symlinked snapshots root before writing outside the workspace', (t) => {
  if (process.platform === 'win32') {
    t.skip('creating filesystem symlinks may require elevated privileges on Windows');
    return;
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-snapshot-create-symlink-'));
  tempDirs.push(root);
  const manager = new WorkspaceManager({
    rootDir: path.join(root, 'workspaces'),
    hostBudget: HOST_BUDGET,
  });
  const workspace = manager.create({ id: 'snapshot-create-symlink-test', backend: 'local' });
  workspace.writeFile('state.txt', 'must-not-escape');

  const outside = path.join(root, 'outside-snapshots');
  fs.mkdirSync(outside);
  const snapshotsRoot = path.join(workspace.meta.dir, 'snapshots');
  fs.symlinkSync(outside, snapshotsRoot, 'dir');

  assert.throws(
    () => workspace.createSnapshot('must-be-rejected'),
    /symlink|symbolic link/i,
  );
  assert.deepEqual(fs.readdirSync(outside), []);
  assert.equal(workspace.readFile('state.txt'), 'must-not-escape');
});


test('snapshot verification and restore reject directory symlink/junction parents on every OS', (t) => {
  const createDirectoryLink = (target, linkPath) => {
    fs.symlinkSync(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
  };

  {
    const { root, workspace, snapshot } = makeWorkspace();
    const outside = path.join(root, 'outside-source');
    fs.mkdirSync(outside);
    const outsideFile = path.join(outside, 'source.txt');
    fs.writeFileSync(outsideFile, 'external-source-canary');

    const snapshotFiles = path.join(workspace.meta.dir, 'snapshots', snapshot.id, 'files');
    createDirectoryLink(outside, path.join(snapshotFiles, 'redirected'));
    updateManifest(workspace, snapshot, (manifest) => {
      manifest[0].relPath = 'redirected/source.txt';
      manifest[0].sizeBytes = fs.statSync(outsideFile).size;
      manifest[0].sha256 = crypto.createHash('sha256').update(fs.readFileSync(outsideFile)).digest('hex');
    });

    const store = new WorkspaceSnapshotStore();
    const verified = store.verify(workspace.meta, snapshot.id);
    assert.equal(verified.ok, false);
    assert.match(verified.problems.join('; '), /symlink|symbolic link/i);
    assert.throws(() => workspace.restoreSnapshot(snapshot.id), /symlink|symbolic link/i);
    assert.equal(fs.readFileSync(outsideFile, 'utf8'), 'external-source-canary');
    assert.equal(workspace.readFile('state.txt'), 'snapshot-state');
  }

  {
    const { root, workspace, snapshot } = makeWorkspace();
    workspace.writeFile('state.txt', 'live-state');
    const outside = path.join(root, 'outside-destination');
    fs.mkdirSync(outside);
    const outsideFile = path.join(outside, 'dest.txt');
    fs.writeFileSync(outsideFile, 'external-destination-canary');

    const snapshotFiles = path.join(workspace.meta.dir, 'snapshots', snapshot.id, 'files');
    const redirectedSnapshotDir = path.join(snapshotFiles, 'redirected');
    fs.mkdirSync(redirectedSnapshotDir);
    fs.copyFileSync(path.join(snapshotFiles, 'state.txt'), path.join(redirectedSnapshotDir, 'dest.txt'));
    createDirectoryLink(outside, path.join(workspace.meta.filesDir, 'redirected'));
    updateManifest(workspace, snapshot, (manifest) => {
      manifest[0].relPath = 'redirected/dest.txt';
    });

    const store = new WorkspaceSnapshotStore();
    const verified = store.verify(workspace.meta, snapshot.id);
    assert.equal(verified.ok, false);
    assert.match(verified.problems.join('; '), /symlink|symbolic link/i);
    assert.throws(() => workspace.restoreSnapshot(snapshot.id), /symlink|symbolic link/i);
    assert.equal(fs.readFileSync(outsideFile, 'utf8'), 'external-destination-canary');
    assert.equal(workspace.readFile('state.txt'), 'live-state');
  }
});


test('restore preserves original files in the backup if the workspace root is replaced during a failed copy', (t) => {
  if (process.platform === 'win32') {
    t.skip('directory symlink creation may require elevated privileges on Windows');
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

  assert.equal(swapped, true);
  assert.ok(fs.lstatSync(filesDir).isSymbolicLink());
  assert.equal(fs.readFileSync(canary, 'utf8'), 'outside-canary');

  const backupDirs = fs.readdirSync(workspace.meta.dir)
    .filter((entry) => entry.startsWith('.restore-backup-'));
  assert.equal(backupDirs.length, 1);
  const backupDir = path.join(workspace.meta.dir, backupDirs[0]);
  assert.equal(fs.readFileSync(path.join(backupDir, 'state.txt'), 'utf8'), 'snapshot-state');
  assert.equal(fs.readFileSync(path.join(backupDir, 'second.txt'), 'utf8'), 'second-original');
});

test('partial backup rename failure rolls moved originals back instead of deleting the backup', () => {
  const { workspace, snapshot } = makeWorkspace();
  workspace.writeFile('second.txt', 'second-original');
  const filesDir = workspace.meta.filesDir;
  const originalNames = fs.readdirSync(filesDir);
  const expected = new Map(originalNames.map(name => [name, fs.readFileSync(path.join(filesDir, name), 'utf8')]));
  const originalRenameSync = fsDefault.renameSync;
  let backupMoves = 0;
  try {
    fsDefault.renameSync = (source, destination) => {
      const destinationPath = path.resolve(String(destination));
      if (path.dirname(destinationPath) !== path.resolve(filesDir) &&
          path.basename(path.dirname(destinationPath)).startsWith('.restore-backup-')) {
        backupMoves += 1;
        if (backupMoves === 2) throw new Error('simulated second backup rename failure');
      }
      return originalRenameSync(source, destination);
    };
    syncBuiltinESMExports();

    assert.throws(
      () => workspace.restoreSnapshot(snapshot.id),
      /restore failed, workspace rolled back: simulated second backup rename failure/,
    );
  } finally {
    fsDefault.renameSync = originalRenameSync;
    syncBuiltinESMExports();
  }

  assert.equal(backupMoves, 2);
  for (const name of originalNames) {
    assert.equal(fs.readFileSync(path.join(filesDir, name), 'utf8'), expected.get(name));
  }
  assert.equal(fs.readdirSync(workspace.meta.dir).filter(name => name.startsWith('.restore-backup-')).length, 0);
});
