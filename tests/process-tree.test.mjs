import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import {
  processGroupExists,
  signalAppProcessTree,
  waitForExit,
  waitForProcessGroupExit,
} from './process-tree.mjs';

test('process-group helpers treat invalid ids as already exited', async () => {
  assert.equal(processGroupExists(0), false);
  assert.equal(processGroupExists(-1), false);
  assert.equal(await waitForProcessGroupExit(0, 10), true);
  assert.equal(await waitForProcessGroupExit(-1, 10), true);
});

test('waitForExit observes an exit event and bounds a process that never exits', async () => {
  const exited = new EventEmitter();
  exited.exitCode = null;
  exited.signalCode = null;
  const completed = waitForExit(exited, 250);
  exited.exitCode = 0;
  exited.emit('exit', 0, null);
  assert.equal(await completed, true);

  const stuck = new EventEmitter();
  stuck.exitCode = null;
  stuck.signalCode = null;
  assert.equal(await waitForExit(stuck, 5), false);
  assert.equal(stuck.listenerCount('exit'), 0, 'timeout removes the exit listener');
});

test('signalAppProcessTree safely ignores a missing ChildProcess handle', () => {
  assert.doesNotThrow(() => signalAppProcessTree(null, 'SIGTERM'));
  assert.doesNotThrow(() => signalAppProcessTree({}, 'SIGKILL'));
});

test('detached Electron-style child teardown waits for the entire process group', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    detached: process.platform !== 'win32',
    stdio: 'ignore',
  });

  const waitForSpawn = new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });

  await waitForSpawn;
  const pid = child.pid;
  try {
    if (process.platform !== 'win32') {
      assert.equal(processGroupExists(pid), true, 'detached child starts in a live process group');
    }

    signalAppProcessTree(child, 'SIGTERM');
    let [leaderExited, groupExited] = await Promise.all([
      waitForExit(child, 3000),
      waitForProcessGroupExit(pid, 3000),
    ]);

    if (!leaderExited || !groupExited) {
      signalAppProcessTree(child, 'SIGKILL');
      [leaderExited, groupExited] = await Promise.all([
        waitForExit(child, 3000),
        waitForProcessGroupExit(pid, 3000),
      ]);
    }

    assert.equal(leaderExited, true, 'child leader exits after SIGTERM/SIGKILL');
    assert.equal(groupExited, true, 'detached process group is gone, not just its leader');
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      signalAppProcessTree(child, 'SIGKILL');
      await waitForExit(child, 3000);
    }
    if (process.platform !== 'win32' && processGroupExists(pid)) {
      signalAppProcessTree(child, 'SIGKILL');
      await waitForProcessGroupExit(pid, 3000);
    }
  }
});
