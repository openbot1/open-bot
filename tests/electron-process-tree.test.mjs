import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import {
  runTaskkillForProcessTree,
  spawnProcessTree,
  terminateProcessTree,
} from './electron-process-tree.mjs';

function waitForLine(stream, pattern, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`timed out waiting for child process output: ${output}`));
    }, timeoutMs);
    const onData = (chunk) => {
      output += chunk.toString();
      const match = output.match(pattern);
      if (!match) return;
      cleanup();
      resolve(match);
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    const cleanup = () => {
      clearTimeout(timer);
      stream.off('data', onData);
      stream.off('error', onError);
    };
    stream.on('data', onData);
    stream.on('error', onError);
  });
}

function assertProcessGone(pid) {
  assert.throws(
    () => process.kill(pid, 0),
    (error) => error && error.code === 'ESRCH',
    `process ${pid} should no longer exist after process-tree teardown`,
  );
}

function fakeTaskkill() {
  const child = new EventEmitter();
  child.kill = (signal) => {
    child.killedSignal = signal;
    return true;
  };
  let invocation;
  return {
    child,
    spawnTaskkill: (...args) => {
      invocation = args;
      return child;
    },
    get invocation() {
      return invocation;
    },
  };
}

test('taskkill adapter uses recursive force flags and accepts only exit code zero', async () => {
  const fake = fakeTaskkill();
  const result = runTaskkillForProcessTree(4321, fake.spawnTaskkill);
  assert.deepEqual(fake.invocation, [
    'taskkill',
    ['/PID', '4321', '/T', '/F'],
    { stdio: 'ignore', windowsHide: true },
  ]);
  fake.child.emit('exit', 0, null);
  await assert.doesNotReject(result);
});


test('taskkill adapter rejects a missing root PID instead of claiming descendant cleanup', async () => {
  const fake = fakeTaskkill();
  const result = runTaskkillForProcessTree(4321, fake.spawnTaskkill);
  // taskkill reports a missing root PID as a non-zero result. Descendant
  // cleanup is unknown in this case, so it must never be treated as success.
  fake.child.emit('exit', 128, null);
  await assert.rejects(result, /taskkill failed for process tree 4321 \(exit code 128/);
});

test('taskkill adapter rejects non-zero and unknown exit codes', async () => {
  for (const code of [1, null]) {
    const fake = fakeTaskkill();
    const result = runTaskkillForProcessTree(4321, fake.spawnTaskkill);
    fake.child.emit('exit', code, null);
    await assert.rejects(result, /taskkill failed for process tree 4321/);
  }
});


test('taskkill adapter kills a hung helper at its deadline and rejects unverified cleanup', async () => {
  const fake = fakeTaskkill();
  const result = runTaskkillForProcessTree(4321, fake.spawnTaskkill, 10);

  await assert.rejects(result, /taskkill exceeded its deadline after 10 ms for process tree 4321/);
  assert.equal(fake.child.killedSignal, undefined === fake.child.killedSignal ? undefined : fake.child.killedSignal);
  assert.equal(fake.child.killedSignal, 'SIGTERM');
});

test('taskkill adapter rejects spawn errors and synchronous spawn failures', async () => {
  const fake = fakeTaskkill();
  const result = runTaskkillForProcessTree(4321, fake.spawnTaskkill);
  fake.child.emit('error', Object.assign(new Error('taskkill missing'), { code: 'ENOENT' }));
  await assert.rejects(result, /Failed to start taskkill for process tree 4321: taskkill missing/);

  await assert.rejects(
    runTaskkillForProcessTree(4321, () => {
      throw new Error('spawn denied');
    }),
    /Failed to start taskkill for process tree 4321: spawn denied/,
  );
});

test('terminateProcessTree stops the Electron-style parent and its child on every supported platform', async () => {
  // On POSIX, both processes inherit the dedicated process group created by
  // spawnProcessTree(). On Windows, taskkill /T must terminate the child tree.
  const parentScript = [
    "const { spawn } = require('node:child_process');",
    "const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
    "if (process.platform !== 'win32') process.on('SIGTERM', () => child.once('exit', () => process.exit(0)));",
    "process.stdout.write('READY ' + child.pid + '\\n');",
    "setInterval(() => {}, 1000);",
  ].join('\n');

  const parent = spawnProcessTree(process.execPath, ['-e', parentScript], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let terminated = false;
  try {
    const ready = await waitForLine(parent.stdout, /READY (\d+)/);
    const childPid = Number(ready[1]);
    assert.ok(Number.isInteger(parent.pid));
    assert.ok(Number.isInteger(childPid));

    await terminateProcessTree(parent, { termTimeoutMs: 3000, killTimeoutMs: 2000 });
    terminated = true;

    assertProcessGone(parent.pid);
    assertProcessGone(childPid);
  } finally {
    // Retry cleanup only when the first teardown did not complete. Re-running
    // taskkill after a successful Windows tree kill would correctly fail
    // because the root PID no longer exists.
    if (!terminated) {
      await terminateProcessTree(parent, { termTimeoutMs: 1000, killTimeoutMs: 1000 });
    }
  }
});


test('terminateProcessTree stops a surviving descendant after the original parent has exited on POSIX', {
  skip: process.platform === 'win32',
}, async () => {
  const parentScript = [
    "const { spawn } = require('node:child_process');",
    "const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
    "process.stdout.write('READY ' + child.pid + '\n', () => process.exit(0));",
  ].join('\n');

  const parent = spawnProcessTree(process.execPath, ['-e', parentScript], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const parentExited = new Promise((resolve, reject) => {
    parent.once('exit', resolve);
    parent.once('error', reject);
  });
  let childPid;
  let terminated = false;
  try {
    const ready = await waitForLine(parent.stdout, /READY (\d+)/);
    childPid = Number(ready[1]);
    await parentExited;

    assert.ok(Number.isInteger(parent.pid));
    assert.ok(Number.isInteger(childPid));
    assert.doesNotThrow(() => process.kill(childPid, 0), 'descendant must still be alive after its parent exits');

    await terminateProcessTree(parent, { termTimeoutMs: 3000, killTimeoutMs: 2000 });
    terminated = true;

    assertProcessGone(parent.pid);
    assertProcessGone(childPid);
  } finally {
    if (!terminated) {
      await terminateProcessTree(parent, { termTimeoutMs: 1000, killTimeoutMs: 1000 });
    }
  }
});
