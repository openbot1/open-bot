import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  FleetConsole,
  getFleetConsoleUsersPath,
  loadFleetConsoleUsers,
  readFleetAuditEvents,
  verifyFleetAuditLog,
} from '../packages/core/dist/fleet/index.js';

function withTempRoot(run) {
  const rootDir = mkdtempSync(join(tmpdir(), 'open-bot-fleet-console-mutations-'));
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

function waitForMarker(child, marker, stderrOf, timeoutMs = 10000) {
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

async function assertMutationWaitsForAuditLease({
  name,
  method,
  args,
  auditAction,
  seedWorkspaceIds = [],
  expectedWorkspaceIds = [],
  expectRemoval = false,
}) {
  await withTempRoot(async (rootDir) => {
    const moduleUrl = new URL('../packages/core/dist/fleet/index.js', import.meta.url).href;
    const store = new FleetConsole(rootDir);
    store.addUser({ userId: 'admin', displayName: 'Admin', role: 'admin' }, 'fixture');
    store.addUser({
      userId: 'target',
      displayName: 'Target User',
      role: 'viewer',
      workspaceIds: seedWorkspaceIds,
    }, 'fixture');

    const usersPath = getFleetConsoleUsersPath(rootDir);
    const before = readFileSync(usersPath, 'utf8');
    const releasePath = join(rootDir, 'release-console-mutation-audit-holder');
    const holderSource = `
      import { existsSync } from 'node:fs';
      import { withFleetAuditTransactionAsync } from ${JSON.stringify(moduleUrl)};
      await withFleetAuditTransactionAsync(
        ${JSON.stringify(rootDir)},
        { actor: 'lock-holder', action: 'test.lock-holder', target: 'fleet-console' },
        async () => {
          process.stdout.write('FLEET_CONSOLE_MUTATION_LOCK_HELD\\n');
          const deadline = Date.now() + 15000;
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
      await waitForMarker(holder, 'FLEET_CONSOLE_MUTATION_LOCK_HELD\\n', () => holderStderr);
      const writerSource = [
        'import { FleetConsole } from ' + JSON.stringify(moduleUrl) + ';',
        'const store = new FleetConsole(' + JSON.stringify(rootDir) + ');',
        "process.stdout.write('FLEET_CONSOLE_MUTATION_ATTEMPTING\\\\n');",
        'store.' + method + '(' + JSON.stringify(args) + ');',
        "process.stdout.write('FLEET_CONSOLE_MUTATION_COMPLETED\\\\n');",
      ].join('\\n');      writer = spawn(process.execPath, ['--input-type=module', '-e', writerSource], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let writerStderr = '';
      writer.stderr.setEncoding('utf8');
      writer.stderr.on('data', (chunk) => { writerStderr += chunk; });
      await waitForMarker(writer, 'FLEET_CONSOLE_MUTATION_ATTEMPTING\\n', () => writerStderr);
      const completed = waitForMarker(writer, 'FLEET_CONSOLE_MUTATION_COMPLETED\\n', () => writerStderr);
      const writerExit = waitForExit(writer);

      await new Promise((resolve) => setTimeout(resolve, 150));
      assert.equal(writer.exitCode, null, `${name}: writer must remain blocked on the audit lease`);
      assert.equal(readFileSync(usersPath, 'utf8'), before, `${name}: user state must remain byte-for-byte unchanged while locked`);

      writeFileSync(releasePath, 'release');
      await completed;
      const exit = await writerExit;
      assert.equal(exit.code, 0, `${name}: writer must complete after the holder releases the lease; stderr: ${writerStderr}`);

      const users = loadFleetConsoleUsers(rootDir);
      const target = users.find((user) => user.userId === 'target');
      if (expectRemoval) {
        assert.equal(target, undefined, `${name}: target user must be removed after lease release`);
      } else {
        assert.deepEqual(target?.workspaceIds, expectedWorkspaceIds, `${name}: workspace assignment must be applied after lease release`);
      }

      const events = readFleetAuditEvents(rootDir);
      const tail = events.slice(-4);
      assert.deepEqual(tail.map((event) => event.action), [
        'test.lock-holder.requested',
        'test.lock-holder.applied',
        `${auditAction}.requested`,
        `${auditAction}.applied`,
      ], `${name}: write-ahead audit events must bracket the mutation`);
      assert.equal(tail[2].detail?.transactionId, tail[3].detail?.transactionId);
      assert.equal(verifyFleetAuditLog(rootDir).ok, true, `${name}: resulting hash-chained audit log must verify`);
    } finally {
      if (writer && writer.exitCode === null && writer.signalCode === null) writer.kill();
      if (holder.exitCode === null && holder.signalCode === null) holder.kill();
      await Promise.allSettled([
        ...(writer ? [waitForExit(writer)] : []),
        waitForExit(holder),
      ]);
    }
  });
}

test('FleetConsole.removeUser waits for the shared audit lease before deleting a user', async () => {
  await assertMutationWaitsForAuditLease({
    name: 'removeUser',
    method: 'removeUser',
    args: ['target', 'operator'],
    auditAction: 'console.user-remove',
    expectRemoval: true,
  });
});

test('FleetConsole.assignWorkspace waits for the shared audit lease before changing assignments', async () => {
  await assertMutationWaitsForAuditLease({
    name: 'assignWorkspace',
    method: 'assignWorkspace',
    args: ['target', 'workspace-alpha', 'operator'],
    auditAction: 'console.workspace-assign',
    expectedWorkspaceIds: ['workspace-alpha'],
  });
});

test('FleetConsole.unassignWorkspace waits for the shared audit lease before changing assignments', async () => {
  await assertMutationWaitsForAuditLease({
    name: 'unassignWorkspace',
    method: 'unassignWorkspace',
    args: ['target', 'workspace-alpha', 'operator'],
    auditAction: 'console.workspace-unassign',
    seedWorkspaceIds: ['workspace-alpha'],
    expectedWorkspaceIds: [],
  });
});
