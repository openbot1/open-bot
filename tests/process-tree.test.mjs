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

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error?.code === 'ESRCH') return false;
    if (error?.code === 'EPERM') return true;
    throw error;
  }
}

async function spawnParentWithChild() {
  const source = [
    "const { spawn } = require('node:child_process');",
    "const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });",
    "process.stdout.write(String(child.pid) + '\\n');",
    "process.on('SIGTERM', () => { if (child.exitCode !== null || child.signalCode !== null) process.exit(0); child.once('exit', () => process.exit(0)); child.kill('SIGTERM'); });",
    "setInterval(() => {}, 1000);",
  ].join(' ');
  const parent = spawn(process.execPath, ['-e', source], {
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });
  await new Promise((resolve, reject) => {
    parent.once('spawn', resolve);
    parent.once('error', reject);
  });
  const childPid = await new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error('descendant PID was not reported')), 3_000);
    parent.stdout.setEncoding('utf8');
    parent.stdout.on('data', (chunk) => {
      output += chunk;
      const value = Number(output.split(/\r?\n/, 1)[0]);
      if (Number.isSafeInteger(value) && value > 0) {
        clearTimeout(timeout);
        resolve(value);
      }
    });
    parent.once('exit', () => {
      clearTimeout(timeout);
      reject(new Error('parent exited before reporting its descendant PID'));
    });
  });
  return { parent, childPid };
}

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

test('detached Electron-style teardown verifies the leader and its descendant', async () => {
  const { parent, childPid } = await spawnParentWithChild();
  const pid = parent.pid;
  try {
    assert.equal(processGroupExists(pid), true, 'the complete process tree is observable');
    assert.equal(isProcessAlive(childPid), true, 'the child process starts before teardown');

    signalAppProcessTree(parent, 'SIGTERM');
    let [leaderExited, groupExited] = await Promise.all([
      waitForExit(parent, 5_000),
      waitForProcessGroupExit(pid, 5_000),
    ]);

    if (!leaderExited || !groupExited) {
      signalAppProcessTree(parent, 'SIGKILL');
      [leaderExited, groupExited] = await Promise.all([
        waitForExit(parent, 5_000),
        waitForProcessGroupExit(pid, 5_000),
      ]);
    }

    assert.equal(leaderExited, true, 'the Electron leader exits after teardown');
    assert.equal(groupExited, true, 'the complete process tree exits, not just its leader');
    if (process.platform === 'win32') {
      assert.equal(isProcessAlive(childPid), false, 'Windows descendant PID is no longer running');
    }
  } finally {
    if (isProcessAlive(pid) || isProcessAlive(childPid)) {
      signalAppProcessTree(parent, 'SIGKILL');
      await Promise.all([waitForExit(parent, 5_000), waitForProcessGroupExit(pid, 5_000)]);
    }
  }
});
