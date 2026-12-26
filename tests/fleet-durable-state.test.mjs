import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync as readSource } from 'node:fs';
import test from 'node:test';

import { writeFleetFileAtomically } from '../packages/core/dist/fleet/atomicFile.js';
import { loadFleetWorkspaces, saveFleetWorkspaces } from '../packages/core/dist/fleet/registry.js';
import { loadFleetConsoleUsers, saveFleetConsoleUsers } from '../packages/core/dist/fleet/console.js';

test('Fleet atomic snapshot replacement persists complete contents and leaves no temp file', () => {
  const root = mkdtempSync(join(tmpdir(), 'fleet-atomic-state-'));
  try {
    const file = join(root, 'state.json');
    writeFleetFileAtomically(file, '{"version":1}\n', 0o600);
    writeFleetFileAtomically(file, '{"version":2}\n', 0o600);
    assert.equal(readFileSync(file, 'utf8'), '{"version":2}\n');
    assert.deepEqual(readdirSync(root), ['state.json']);
    if (process.platform !== 'win32') {
      assert.equal(statSync(file).mode & 0o777, 0o600);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Fleet registry and console snapshots use fsynced atomic replacement', () => {
  const registrySource = readSource(new URL('../packages/core/src/fleet/registry.ts', import.meta.url), 'utf8');
  const consoleSource = readSource(new URL('../packages/core/src/fleet/console.ts', import.meta.url), 'utf8');
  const atomicSource = readSource(new URL('../packages/core/src/fleet/atomicFile.ts', import.meta.url), 'utf8');

  assert.match(registrySource, /writeFleetFileAtomically\(filePath,/);
  assert.match(consoleSource, /writeFleetFileAtomically\(filePath,/);
  assert.match(atomicSource, /fs\.writeFileSync\(fd, contents, 'utf8'\)[\s\S]*?fs\.fsyncSync\(fd\)[\s\S]*?fs\.renameSync\(tmp, filePath\)/);
  assert.match(atomicSource, /fs\.renameSync\(tmp, filePath\)[\s\S]*?fs\.fsyncSync\(directoryFd\)/);
  assert.doesNotMatch(registrySource, /writeFileSync\(tmp/);
  assert.doesNotMatch(consoleSource, /writeFileSync\(tmp/);
});

test('registry and console snapshot APIs round-trip after durable replacement', () => {
  const root = mkdtempSync(join(tmpdir(), 'fleet-state-roundtrip-'));
  try {
    saveFleetWorkspaces(root, []);
    assert.deepEqual(loadFleetWorkspaces(root), []);
    saveFleetConsoleUsers(root, []);
    assert.deepEqual(loadFleetConsoleUsers(root), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Fleet lock publishes complete owner metadata atomically before exposing the lock path', () => {
  const lockSource = readSource(new URL('../packages/core/src/fleet/fileLock.ts', import.meta.url), 'utf8');

  assert.match(
    lockSource,
    /fs\.writeFileSync\(fd,[\s\S]*?fs\.fsyncSync\(fd\)[\s\S]*?fs\.closeSync\(fd\)[\s\S]*?fs\.linkSync\(claimPath, lockPath\)/,
    'the complete owner record must be fsynced before atomic no-overwrite publication',
  );
  assert.doesNotMatch(
    lockSource,
    /fs\.openSync\(lockPath,\s*'wx'/,
    'the public lock path must never be created empty before owner metadata exists',
  );
  assert.match(
    lockSource,
    /if \(!owner\)[\s\S]*?return false;/,
    'an ownerless or malformed lock must fail closed rather than be reclaimed by age',
  );
});

test('Fleet reaper lease is owner-recorded and released by token, not an anonymous directory', () => {
  const lockSource = readSource(new URL('../packages/core/src/fleet/fileLock.ts', import.meta.url), 'utf8');
  const docsSource = readSource(new URL('../docs/fleet.md', import.meta.url), 'utf8');

  assert.match(lockSource, /const reaperLease = createLease\(reaperLockPath\)/);
  assert.match(lockSource, /releaseLease\(reaperLockPath, reaperLease\)/);
  assert.ok(lockSource.includes('reaper pid ${reaperOwner.pid} on ${reaperOwner.hostname}'));
  assert.match(docsSource, /Khôi phục lock còn sót sau crash/);
  assert.match(docsSource, /không có auto-reaper/);
});

test('Fleet lock owner parsing requires an explicit non-empty hostname before stale-owner checks', () => {
  const lockSource = readSource(new URL('../packages/core/src/fleet/fileLock.ts', import.meta.url), 'utf8');

  assert.match(lockSource, /typeof parsed\.hostname !== 'string'/);
  assert.match(lockSource, /parsed\.hostname\.trim\(\)\.length === 0/);
  assert.match(lockSource, /hostname: parsed\.hostname,/);
  assert.doesNotMatch(lockSource, /typeof parsed\.hostname === 'string' \? parsed\.hostname : HOSTNAME/);
});
