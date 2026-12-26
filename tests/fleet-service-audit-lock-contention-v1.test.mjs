import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { fakeMachineProfile } from '../packages/core/dist/compute/probe.js';
import { FleetManager, readFleetAuditEvents, verifyFleetAuditLog } from '../packages/core/dist/fleet/index.js';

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
  const rootDir = mkdtempSync(join(tmpdir(), 'open-bot-fleet-service-lock-'));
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
    const onError = (error) => { cleanup(); reject(error); };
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
  return new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
}

test('FleetManager.startService does not spawn a worker before acquiring the shared audit lease', async () => {
  await withTempRoot(async (rootDir) => {
    const setup = new FleetManager({ rootDir, probeFn: async () => fakeMachineProfile() });
    let workspace;
    try {
      workspace = await setup.createWorkspace({ name: 'audit-lock-service', osUser: 'audit-lock-service', port: await allocateAvailablePort() }, 'fixture-setup');
    } finally {
      await setup.dispose();
    }

    const moduleUrl = new URL('../packages/core/dist/fleet/index.js', import.meta.url).href;
    const probeUrl = new URL('../packages/core/dist/compute/probe.js', import.meta.url).href;
    const releasePath = join(rootDir, 'release-service-audit-holder');
    const spawnMarkerPath = join(rootDir, 'service-spawned.pid');
    const holderSource = `
      import { existsSync } from 'node:fs';
      import { withFleetAuditTransactionAsync } from ${JSON.stringify(moduleUrl)};
      await withFleetAuditTransactionAsync(
        ${JSON.stringify(rootDir)},
        { actor: 'lock-holder', action: 'test.service-lock-holder', target: 'fleet-service' },
        async () => {
          process.stdout.write('FLEET_SERVICE_AUDIT_LOCK_HELD\\n');
          const deadline = Date.now() + 15000;
          while (!existsSync(${JSON.stringify(releasePath)})) {
            if (Date.now() >= deadline) throw new Error('test did not release the Fleet service audit lease');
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
    let writerCompleted = false;
    try {
      await waitForMarker(holder, 'FLEET_SERVICE_AUDIT_LOCK_HELD\n', () => holderStderr);
      const writerSource = `
        import { spawn } from 'node:child_process';
        import { writeFileSync } from 'node:fs';
        import { fakeMachineProfile } from ${JSON.stringify(probeUrl)};
        import { FleetManager } from ${JSON.stringify(moduleUrl)};
        const manager = new FleetManager({
          rootDir: ${JSON.stringify(rootDir)},
          probeFn: async () => fakeMachineProfile(),
          serviceOptions: {
            spawnFn: (command, args, options) => {
              const child = spawn(command, args, options);
              if (child.pid) writeFileSync(${JSON.stringify(spawnMarkerPath)}, String(child.pid));
              return child;
            },
          },
        });
        try {
          process.stdout.write('FLEET_SERVICE_START_ATTEMPTING\\n');
          const started = await manager.startService(${JSON.stringify(workspace.id)}, 'operator');
          process.stdout.write('FLEET_SERVICE_STARTED:' + started.service.state + '\\n');
          const stopped = await manager.stopService(${JSON.stringify(workspace.id)}, 'operator');
          process.stdout.write('FLEET_SERVICE_STOPPED:' + stopped.service.state + '\\n');
        } finally {
          await manager.dispose();
        }
      `;
      writer = spawn(process.execPath, ['--input-type=module', '-e', writerSource], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let writerStderr = '';
      writer.stderr.setEncoding('utf8');
      writer.stderr.on('data', (chunk) => { writerStderr += chunk; });
      await waitForMarker(writer, 'FLEET_SERVICE_START_ATTEMPTING\n', () => writerStderr);
      const writerMarker = waitForMarker(writer, 'FLEET_SERVICE_STOPPED:stopped\n', () => writerStderr);
      const writerExit = waitForExit(writer);

      // startService must acquire the shared audit lease before its spawn callback can run.
      await new Promise((resolve) => setTimeout(resolve, 150));
      assert.equal(writer.exitCode, null, 'the competing service start must remain blocked on the audit lease');
      assert.equal(existsSync(spawnMarkerPath), false, 'no service worker may spawn while the audit lease is owned by another process');

      writeFileSync(releasePath, 'release');
      const output = await writerMarker;
      assert.match(output, /FLEET_SERVICE_STARTED:running/);
      assert.match(output, /FLEET_SERVICE_STOPPED:stopped/);
      await waitForExit(holder);
      const exit = await writerExit;
      assert.equal(exit.code, 0, 'the service writer must finish start + stop cleanly');
      writerCompleted = true;
      assert.equal(existsSync(spawnMarkerPath), true, 'the worker may spawn after the transaction lease is released');

      const events = readFleetAuditEvents(rootDir);
      const relevant = events.filter((event) => event.action.startsWith('test.service-lock-holder.') ||
        event.action === 'service.start.requested' || event.action === 'service.start.applied' ||
        event.action === 'service.stop.requested' || event.action === 'service.stop.applied');
      assert.deepEqual(relevant.map((event) => event.action), [
        'test.service-lock-holder.requested',
        'test.service-lock-holder.applied',
        'service.start.requested',
        'service.start.applied',
        'service.stop.requested',
        'service.stop.applied',
      ]);
      assert.equal(verifyFleetAuditLog(rootDir).ok, true);
    } finally {
      if (writer && writer.exitCode === null && writer.signalCode === null) writer.kill();
      if (holder.exitCode === null && holder.signalCode === null) holder.kill();
      if (!writerCompleted && existsSync(spawnMarkerPath)) {
        const pid = Number(readFileSync(spawnMarkerPath, 'utf8'));
        if (Number.isInteger(pid) && pid > 0) {
          try { process.kill(pid, 'SIGTERM'); } catch { /* worker already exited */ }
        }
      }
      await Promise.allSettled([...(writer ? [waitForExit(writer)] : []), waitForExit(holder)]);
    }
  });
});