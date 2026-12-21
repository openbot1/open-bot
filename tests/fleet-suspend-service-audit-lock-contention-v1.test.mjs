import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { fakeMachineProfile } from '../packages/core/dist/compute/probe.js';
import {
  FleetManager,
  withFleetAuditTransactionAsync,
} from '../packages/core/dist/fleet/index.js';

async function allocateAvailablePort() {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('OS did not return an available loopback port.'));
        return;
      }
      const port = address.port;
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

function withTempRoot(run) {
  const rootDir = mkdtempSync(join(tmpdir(), 'open-bot-fleet-suspend-lock-'));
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
      reject(new Error('child did not emit ' + marker + ': ' + stderrOf()));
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
      reject(new Error('child exited before ' + marker + ' (code=' + code + ', signal=' + signal + '): ' + stderrOf()));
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

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

test('FleetManager.suspendWorkspace waits for audit lease before stopping worker and suspending workspace', async () => {
  await withTempRoot(async (rootDir) => {
    const moduleUrl = new URL('../packages/core/dist/fleet/index.js', import.meta.url).href;
    const manager = new FleetManager({
      rootDir,
      probeFn: async () => fakeMachineProfile(),
    });
    let holder;
    let writer;

    try {
      const workspace = await manager.createWorkspace({
        name: 'suspend-lock-workspace',
        osUser: 'suspend-lock-workspace',
        port: await allocateAvailablePort(),
      }, 'fixture');
      const started = await manager.startService(workspace.id, 'fixture');
      assert.equal(started.service.state, 'running');
      assert.ok(typeof started.service.pid === 'number' && started.service.pid > 0);
      const pid = started.service.pid;
      const registryPath = join(rootDir, 'fleet.json');
      const registryBeforeSuspend = readFileSync(registryPath, 'utf8');
      const releasePath = join(rootDir, 'release-suspend-audit-holder');

      const holderSource = [
        "import { existsSync } from 'node:fs';",
        'import { withFleetAuditTransactionAsync } from ' + JSON.stringify(moduleUrl) + ';',
        'await withFleetAuditTransactionAsync(' + JSON.stringify(rootDir) + ', { actor: "lock-holder", action: "test.lock-holder", target: "workspace-suspend" }, async () => {',
        "  process.stdout.write('FLEET_SUSPEND_AUDIT_LOCK_HELD\\n');",
        '  const deadline = Date.now() + 20000;',
        '  while (!existsSync(' + JSON.stringify(releasePath) + ')) {',
        "    if (Date.now() >= deadline) throw new Error('test did not release workspace-suspend audit lease');",
        '    await new Promise((resolve) => setTimeout(resolve, 5));',
        '  }',
        '});',
      ].join('\n');

      holder = spawn(process.execPath, ['--input-type=module', '-e', holderSource], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let holderStderr = '';
      holder.stderr.setEncoding('utf8');
      holder.stderr.on('data', (chunk) => { holderStderr += chunk; });
      await waitForMarker(holder, 'FLEET_SUSPEND_AUDIT_LOCK_HELD\n', () => holderStderr);

      const writerSource = [
        'import { FleetManager } from ' + JSON.stringify(moduleUrl) + ';',
        'const manager = new FleetManager({ rootDir: ' + JSON.stringify(rootDir) + ' });',
        "process.stdout.write('FLEET_SUSPEND_ATTEMPTING\\n');",
        'const result = await manager.suspendWorkspace(' + JSON.stringify(workspace.id) + ', "operator");',
        "if (result.status !== 'suspended' || result.serviceState !== 'stopped') throw new Error('suspendWorkspace did not confirm stopped + suspended state');",
        "process.stdout.write('FLEET_SUSPEND_COMPLETED\\n');",
        'await manager.dispose();',
      ].join('\n');
      writer = spawn(process.execPath, ['--input-type=module', '-e', writerSource], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let writerStderr = '';
      writer.stderr.setEncoding('utf8');
      writer.stderr.on('data', (chunk) => { writerStderr += chunk; });
      await waitForMarker(writer, 'FLEET_SUSPEND_ATTEMPTING\n', () => writerStderr);
      const completed = waitForMarker(writer, 'FLEET_SUSPEND_COMPLETED\n', () => writerStderr);
      const writerExit = waitForExit(writer);

      await new Promise((resolve) => setTimeout(resolve, 200));
      // Read the canonical file directly: an in-memory view can hide a premature cross-process publish.
      assert.equal(writer.exitCode, null, 'suspend writer must remain blocked while another process owns the audit lease');
      assert.equal(
        readFileSync(registryPath, 'utf8'),
        registryBeforeSuspend,
        'suspend intent must not change registry state before lease acquisition',
      );
      assert.equal(manager.getWorkspace(workspace.id).status, 'active');
      assert.equal(manager.getWorkspace(workspace.id).serviceState, 'running');
      assert.equal(manager.getWorkspace(workspace.id).pid, pid);
      assert.equal(isPidAlive(pid), true, 'the worker must remain alive until the suspend transaction acquires the lease');

      writeFileSync(releasePath, 'release');
      await completed;
      const exit = await writerExit;
      assert.equal(exit.code, 0, 'suspend writer must complete after lease release; stderr: ' + writerStderr);

      const suspended = manager.getWorkspace(workspace.id);
      assert.equal(suspended.status, 'suspended');
      assert.equal(suspended.serviceState, 'stopped');
      assert.equal(suspended.pid, undefined);
      assert.equal(isPidAlive(pid), false, 'suspendWorkspace must confirm the original worker process exited');

      const events = manager.listAudit().slice(-4);
      assert.deepEqual(events.map((event) => event.action), [
        'test.lock-holder.requested',
        'test.lock-holder.applied',
        'workspace.suspend.requested',
        'workspace.suspend.applied',
      ]);
      assert.equal(events[2].detail?.transactionId, events[3].detail?.transactionId);
      assert.equal(manager.verifyAudit().ok, true, 'the resulting audit hash chain must verify');
    } finally {
      if (writer && writer.exitCode === null && writer.signalCode === null) writer.kill();
      if (holder && holder.exitCode === null && holder.signalCode === null) holder.kill();
      await Promise.allSettled([
        ...(writer ? [waitForExit(writer)] : []),
        ...(holder ? [waitForExit(holder)] : []),
      ]);
      await manager.dispose();
    }
  });
});
