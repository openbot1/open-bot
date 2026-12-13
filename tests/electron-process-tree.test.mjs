import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnProcessTree, terminateProcessTree } from './electron-process-tree.mjs';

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

test('terminateProcessTree stops the Electron-style parent and its child on POSIX', {
  skip: process.platform === 'win32',
}, async () => {
  // The parent deliberately leaves a child process running and keeps its
  // own event loop alive. Both inherit the dedicated process group created
  // by spawnProcessTree(), matching Electron's renderer/utility descendants.
  const parentScript = [
    "const { spawn } = require('node:child_process');",
    "const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
    "process.on('SIGTERM', () => child.once('exit', () => process.exit(0)));",
    "process.stdout.write('READY ' + child.pid + '\\n');",
    "setInterval(() => {}, 1000);",
  ].join('\n');

  const parent = spawnProcessTree(process.execPath, ['-e', parentScript], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let childPid;
  try {
    const ready = await waitForLine(parent.stdout, /READY (\d+)/);
    childPid = Number(ready[1]);
    assert.ok(Number.isInteger(parent.pid));
    assert.ok(Number.isInteger(childPid));

    await terminateProcessTree(parent, { termTimeoutMs: 3000, killTimeoutMs: 2000 });

    assertProcessGone(parent.pid);
    assertProcessGone(childPid);
  } finally {
    // Idempotent cleanup also covers assertion and readiness failures.
    await terminateProcessTree(parent, { termTimeoutMs: 1000, killTimeoutMs: 1000 });
  }
});
