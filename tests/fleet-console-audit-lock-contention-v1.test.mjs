import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  getFleetConsoleUsersPath,
  loadFleetConsoleUsers,
  readFleetAuditEvents,
  verifyFleetAuditLog,
} from '../packages/core/dist/fleet/index.js';

function withTempRoot(run) {
  const rootDir = mkdtempSync(join(tmpdir(), 'open-bot-fleet-console-lock-'));
  let result;
  try {
    result = run(rootDir);
  } catch (error) {
    rmSync(rootDir, { recursive: true, force: true });
    throw error;
  }
  if (result && typeof result.then === 'function') {
    return result.finally(() => rmSync(rootDir, { recursive: true, force: true }));
  }
  rmSync(rootDir, { recursive: true, force: true });
  return result;
}

function waitForMarker(child, marker, stderrOf, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`child did not emit ${marker}: ${stderrOf()}`));
    }, timeoutMs);
    const onData = (chunk) => {
      output += chunk;
      if (output.includes(marker)) {
        cleanup();
        resolve(output);
      }
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    const onExit = (code, signal) => {
      cleanup();
      reject(new Error(`child exited before ${marker} (code=${code}, signal=${signal}): ${stderrOf()}`));
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.stdout.off('data', onData);
      child.off('error', onError);
      child.off('exit', onExit);
    };
    child.stdout.on('data', onData);
    child.once('error', onError);
    child.once('exit', onExit);
  });
}

function waitForExit(child) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  }
  return new Promise((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
}

test('FleetConsole.addUser waits for the shared audit lease before persisting a user', async () => {
  await withTempRoot(async (rootDir) => {
    const moduleUrl = new URL('../packages/core/dist/fleet/index.js', import.meta.url).href;
    const releasePath = join(rootDir, 'release-console-audit-holder');
    const holderSource = `
      import { existsSync } from 'node:fs';
      import { withFleetAuditTransactionAsync } from ${JSON.stringify(moduleUrl)};
      await withFleetAuditTransactionAsync(
        ${JSON.stringify(rootDir)},
        { actor: 'lock-holder', action: 'test.lock-holder', target: 'fleet-console' },
        async () => {
          process.stdout.write('FLEET_CONSOLE_AUDIT_LOCK_HELD\\n');
          const deadline = Date.now() + 10000;
          while (!existsSync(${JSON.stringify(releasePath)})) {
            if (Date.now() >= deadline) throw new Error('test did not release the Fleet Console audit lease');
            await new Promise((resolve) => setTimeout(resolve, 5));
          }
        },
      );
    `;
    const holder = spawn(process.execPath, ['--input-type=module', '-e', holderSource], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let holderStderr = '';
    holder.stderr.setEncoding('utf8');
    holder.stderr.on('data', (chunk) => { holderStderr += chunk; });
    let writer;

    try {
      await waitForMarker(holder, 'FLEET_CONSOLE_AUDIT_LOCK_HELD\n', () => holderStderr);
      const usersPath = getFleetConsoleUsersPath(rootDir);
      const writerSource = `
        import { FleetConsole } from ${JSON.stringify(moduleUrl)};
        const consoleStore = new FleetConsole(${JSON.stringify(rootDir)});
        process.stdout.write('FLEET_CONSOLE_ADD_USER_ATTEMPTING\\n');
        consoleStore.addUser({ userId: 'alice', displayName: 'Alice', role: 'viewer' }, 'operator');
        process.stdout.write('FLEET_CONSOLE_USER_ADDED\\n');
      `;
      writer = spawn(process.execPath, ['--input-type=module', '-e', writerSource], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let writerStderr = '';
      writer.stderr.setEncoding('utf8');
      writer.stderr.on('data', (chunk) => { writerStderr += chunk; });
      await waitForMarker(writer, 'FLEET_CONSOLE_ADD_USER_ATTEMPTING\n', () => writerStderr);
      const writerMarker = waitForMarker(writer, 'FLEET_CONSOLE_USER_ADDED\n', () => writerStderr);
      const writerExit = waitForExit(writer);

      // While another process owns the audit lease, addUser must not enter its
      // mutation callback or publish fleet-console-users.json.
      await new Promise((resolve) => setTimeout(resolve, 150));
      assert.equal(writer.exitCode, null, 'the competing console writer must still be waiting for the audit lease');
      assert.equal(existsSync(usersPath), false, 'the console user file must not be written before the audit lease is acquired');

      writeFileSync(releasePath, 'release');
      const markerOutput = await writerMarker;
      assert.match(markerOutput, /FLEET_CONSOLE_USER_ADDED/);
      const exit = await writerExit;
      assert.equal(exit.code, 0, 'FleetConsole.addUser child must complete after the holder releases the lease');

      const users = loadFleetConsoleUsers(rootDir);
      assert.deepEqual(users.map((user) => ({ userId: user.userId, role: user.role })), [
        { userId: 'alice', role: 'viewer' },
      ]);
      const events = readFleetAuditEvents(rootDir);
      assert.deepEqual(events.map((event) => event.action), [
        'test.lock-holder.requested',
        'test.lock-holder.applied',
        'console.user-add.requested',
        'console.user-add.applied',
      ]);
      assert.equal(events[2].detail?.transactionId, events[3].detail?.transactionId);
      assert.equal(verifyFleetAuditLog(rootDir).ok, true);
    } finally {
      if (writer && writer.exitCode === null && writer.signalCode === null) writer.kill();
      if (holder.exitCode === null && holder.signalCode === null) holder.kill();
      await Promise.allSettled([...(writer ? [waitForExit(writer)] : []), waitForExit(holder)]);
    }
  });
});
