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
  const rootDir = mkdtempSync(join(tmpdir(), 'open-bot-fleet-restart-lock-'));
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

function waitForMarker(child, marker, stderrOf, timeoutMs = 20000) {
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

test('FleetManager.restartService waits for audit lease before stopping old worker or spawning replacement', async () => {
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
        name: 'restart-lock-workspace',
        osUser: 'restart-lock-workspace',
        port: await allocateAvailablePort(),
      }, 'fixture');
      const started = await manager.startService(workspace.id, 'fixture');
      assert.equal(started.service.state, 'running');
      assert.ok(typeof started.service.pid === 'number' && started.service.pid > 0);
      const originalPid = started.service.pid;
      const registryPath = join(rootDir, 'fleet.json');
      const registryBeforeRestart = readFileSync(registryPath, 'utf8');
      const releasePath = join(rootDir, 'release-restart-audit-holder');
      const disposePath = join(rootDir, 'dispose-restarted-service-manager');

      const holderSource = [
        "import { existsSync } from 'node:fs';",
        'import { withFleetAuditTransactionAsync } from ' + JSON.stringify(moduleUrl) + ';',
        'await withFleetAuditTransactionAsync(' + JSON.stringify(rootDir) + ', { actor: "lock-holder", action: "test.lock-holder", target: "workspace-restart" }, async () => {',
        "  process.stdout.write('FLEET_RESTART_AUDIT_LOCK_HELD\\n');",
        '  const deadline = Date.now() + 25000;',
        '  while (!existsSync(' + JSON.stringify(releasePath) + ')) {',
        "    if (Date.now() >= deadline) throw new Error('test did not release workspace-restart audit lease');",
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
      await waitForMarker(holder, 'FLEET_RESTART_AUDIT_LOCK_HELD\n', () => holderStderr);

      const writerSource = [
        'import { existsSync } from "node:fs";',
        'import { FleetManager } from ' + JSON.stringify(moduleUrl) + ';',
        'const manager = new FleetManager({ rootDir: ' + JSON.stringify(rootDir) + ' });',
        "process.stdout.write('FLEET_RESTART_ATTEMPTING\\n');",
        'const result = await manager.restartService(' + JSON.stringify(workspace.id) + ', "operator");',
        "if (result.service.state !== 'running') throw new Error('restartService did not confirm a running replacement worker');",
        "process.stdout.write('FLEET_RESTART_RESULT ' + JSON.stringify({ pid: result.service.pid }) + '\\n');",
        "process.stdout.write('FLEET_RESTART_COMPLETED\\n');",
        'const deadline = Date.now() + 20000;',
        'while (!existsSync(' + JSON.stringify(disposePath) + ')) {',
        "  if (Date.now() >= deadline) throw new Error('parent did not release restarted service manager');",
        '  await new Promise((resolve) => setTimeout(resolve, 5));',
        '}',
        'const stopped = await manager.stopService(' + JSON.stringify(workspace.id) + ', "operator");',
        "if (stopped.service.state !== 'stopped') throw new Error('replacement worker did not stop cleanly after restart assertions');",
        'await manager.dispose();',
        "process.stdout.write('FLEET_RESTART_DISPOSED\\n');",
      ].join('\n');
      writer = spawn(process.execPath, ['--input-type=module', '-e', writerSource], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let writerStderr = '';
      writer.stderr.setEncoding('utf8');
      writer.stderr.on('data', (chunk) => { writerStderr += chunk; });
      await waitForMarker(writer, 'FLEET_RESTART_ATTEMPTING\n', () => writerStderr);
      const completed = waitForMarker(writer, 'FLEET_RESTART_COMPLETED\n', () => writerStderr);

      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(writer.exitCode, null, 'restart writer must remain blocked while another process owns the audit lease');
      assert.equal(
        readFileSync(registryPath, 'utf8'),
        registryBeforeRestart,
        'restart intent must not change the registry before lease acquisition',
      );
      assert.equal(manager.getWorkspace(workspace.id).serviceState, 'running');
      assert.equal(manager.getWorkspace(workspace.id).pid, originalPid);
      assert.equal(isPidAlive(originalPid), true, 'the original worker must remain alive until the restart transaction acquires the lease');

      writeFileSync(releasePath, 'release');
      const output = await completed;
      const resultLine = output.split(/\r?\n/).find((line) => line.startsWith('FLEET_RESTART_RESULT '));
      assert.ok(resultLine, 'restart child must emit the confirmed replacement PID');
      const replacementPid = JSON.parse(resultLine.slice('FLEET_RESTART_RESULT '.length)).pid;
      assert.ok(typeof replacementPid === 'number' && replacementPid > 0);
      assert.notEqual(replacementPid, originalPid);

      const restarted = manager.getWorkspace(workspace.id);
      assert.equal(restarted.serviceState, 'running');
      assert.equal(restarted.pid, replacementPid);
      assert.equal(isPidAlive(originalPid), false, 'the original worker must exit after restart');
      assert.equal(isPidAlive(replacementPid), true, 'the replacement worker must remain alive until manager disposal');

      const restartEvents = manager.listAudit().filter((event) => (
        event.action === 'service.restart.requested' || event.action === 'service.restart.applied'
      ));
      assert.deepEqual(restartEvents.map((event) => event.action), [
        'service.restart.requested',
        'service.restart.applied',
      ]);
      assert.equal(restartEvents[0].detail?.transactionId, restartEvents[1].detail?.transactionId);
      assert.equal(manager.verifyAudit().ok, true, 'the resulting audit hash chain must verify');

      writeFileSync(disposePath, 'dispose');
      await waitForMarker(writer, 'FLEET_RESTART_DISPOSED\n', () => writerStderr);
      const finalExit = await waitForExit(writer);
      assert.equal(finalExit.code, 0, 'child manager must dispose the replacement worker cleanly');
      assert.equal(manager.getWorkspace(workspace.id).serviceState, 'stopped');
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
