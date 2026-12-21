import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { fakeMachineProfile } from '../packages/core/dist/compute/probe.js';
import {
  FleetManager,
  withFleetAuditTransactionAsync,
} from '../packages/core/dist/fleet/index.js';

function withTempRoot(run) {
  const rootDir = mkdtempSync(join(tmpdir(), 'open-bot-fleet-stop-lock-'));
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

test('FleetManager.stopService waits for the audit lease before killing the service worker', async () => {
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
        name: 'stop-lock-workspace',
        osUser: 'stop-lock-workspace',
      }, 'fixture');
      const started = await manager.startService(workspace.id, 'fixture');
      assert.equal(started.service.state, 'running');
      assert.ok(typeof started.service.pid === 'number' && started.service.pid > 0);
      const pid = started.service.pid;
      const registryPath = join(rootDir, 'fleet.json');
      const registryBeforeStop = readFileSync(registryPath, 'utf8');
      const releasePath = join(rootDir, 'release-stop-audit-holder');

      const holderSource = [
        "import { existsSync } from 'node:fs';",
        'import { withFleetAuditTransactionAsync } from ' + JSON.stringify(moduleUrl) + ';',
        'await withFleetAuditTransactionAsync(' + JSON.stringify(rootDir) + ', { actor: "lock-holder", action: "test.lock-holder", target: "service-stop" }, async () => {',
        "  process.stdout.write('FLEET_STOP_AUDIT_LOCK_HELD\\n');",
        '  const deadline = Date.now() + 20000;',
        '  while (!existsSync(' + JSON.stringify(releasePath) + ')) {',
        "    if (Date.now() >= deadline) throw new Error('test did not release service-stop audit lease');",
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
      await waitForMarker(holder, 'FLEET_STOP_AUDIT_LOCK_HELD\n', () => holderStderr);

      const writerSource = [
        'import { FleetManager } from ' + JSON.stringify(moduleUrl) + ';',
        'import { execFileSync } from "node:child_process";',
        'import { fileURLToPath } from "node:url";',
        'const expectedWorkerPath = fileURLToPath(new URL("serviceWorker.js", ' + JSON.stringify(moduleUrl) + '));',
        'const pid = ' + JSON.stringify(pid) + ';',
        'if (process.platform === "win32") {',
        '  const queryStarted = Date.now();',
        '  const commandLine = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Get-CimInstance Win32_Process -Filter \'ProcessId = " + pid + "\' | ForEach-Object { [Console]::Write($_.CommandLine) }"], { encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "ignore"] });',
        '  process.stdout.write("FLEET_STOP_DIAGNOSTIC " + JSON.stringify({ expectedWorkerPath, commandLine, queryMs: Date.now() - queryStarted }) + "\\n");',
        '}',
        'const manager = new FleetManager({ rootDir: ' + JSON.stringify(rootDir) + ' });',
        "process.stdout.write('FLEET_STOP_ATTEMPTING\\n');",
        'const result = await manager.stopService(' + JSON.stringify(workspace.id) + ', "operator");',
        "if (result.service.state !== 'stopped') throw new Error('stopService did not confirm stopped state');",
        "process.stdout.write('FLEET_STOP_COMPLETED\\n');",
        'await manager.dispose();',
      ].join('\n');
      writer = spawn(process.execPath, ['--input-type=module', '-e', writerSource], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let writerStderr = '';
      writer.stderr.setEncoding('utf8');
      writer.stderr.on('data', (chunk) => { writerStderr += chunk; });
      const writerAttemptOutput = await waitForMarker(writer, 'FLEET_STOP_ATTEMPTING\n', () => writerStderr);;
      const identityDiagnostic = writerAttemptOutput.split(/\r?\n/).find((line) => line.startsWith('FLEET_STOP_DIAGNOSTIC '));
      if (identityDiagnostic) console.log(identityDiagnostic);
      const completed = waitForMarker(writer, 'FLEET_STOP_COMPLETED\n', () => writerStderr);
      const writerExit = waitForExit(writer);

      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(writer.exitCode, null, 'the stop writer must remain blocked while another process owns the audit lease');
      assert.equal(readFileSync(registryPath, 'utf8'), registryBeforeStop, 'stop intent must not change the registry before audit lease acquisition');
      assert.equal(isPidAlive(pid), true, 'the service worker must remain alive until the stop transaction acquires the lease');
      assert.equal(manager.getWorkspace(workspace.id).serviceState, 'running');
      assert.equal(manager.getWorkspace(workspace.id).pid, pid);

      writeFileSync(releasePath, 'release');
      await completed;
      const exit = await writerExit;
      assert.equal(exit.code, 0, 'the stop writer must complete after lease release; stderr: ' + writerStderr);

      const stopped = manager.getWorkspace(workspace.id);
      assert.equal(stopped.serviceState, 'stopped');
      assert.equal(stopped.pid, undefined);
      assert.equal(isPidAlive(pid), false, 'stopService must confirm that the original worker process has exited');

      const stopEvents = manager.listAudit().filter((event) => (
        event.action === 'service.stop.requested' || event.action === 'service.stop.applied'
      ));
      assert.deepEqual(stopEvents.map((event) => event.action), [
        'service.stop.requested',
        'service.stop.applied',
      ]);
      assert.equal(stopEvents[0].detail?.transactionId, stopEvents[1].detail?.transactionId);
      assert.equal(manager.verifyAudit().ok, true, 'the complete audit hash chain must remain valid');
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
