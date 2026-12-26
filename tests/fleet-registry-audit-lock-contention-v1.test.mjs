import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { fakeMachineProfile } from '../packages/core/dist/compute/probe.js';
import {
  FleetManager,
  loadFleetWorkspaces,
  readFleetAuditEvents,
  verifyFleetAuditLog,
} from '../packages/core/dist/fleet/index.js';

function withTempRoot(run) {
  const rootDir = mkdtempSync(join(tmpdir(), 'open-bot-fleet-registry-lock-'));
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

test('FleetManager.renameWorkspace does not change registry before acquiring the shared audit lease', async () => {
  await withTempRoot(async (rootDir) => {
    const setup = new FleetManager({ rootDir, probeFn: async () => fakeMachineProfile() });
    let workspace;
    try {
      workspace = await setup.createWorkspace({ name: 'before-rename', osUser: 'registry-lock' }, 'fixture-setup');
    } finally {
      await setup.dispose();
    }

    const moduleUrl = new URL('../packages/core/dist/fleet/index.js', import.meta.url).href;
    const releasePath = join(rootDir, 'release-registry-audit-holder');
    const holderSource = `
      import { existsSync } from 'node:fs';
      import { withFleetAuditTransactionAsync } from ${JSON.stringify(moduleUrl)};
      await withFleetAuditTransactionAsync(
        ${JSON.stringify(rootDir)},
        { actor: 'lock-holder', action: 'test.registry-lock-holder', target: 'fleet-registry' },
        async () => {
          process.stdout.write('FLEET_REGISTRY_AUDIT_LOCK_HELD\\n');
          const deadline = Date.now() + 15000;
          while (!existsSync(${JSON.stringify(releasePath)})) {
            if (Date.now() >= deadline) throw new Error('test did not release the Fleet registry audit lease');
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
      await waitForMarker(holder, 'FLEET_REGISTRY_AUDIT_LOCK_HELD\n', () => holderStderr);
      const writerSource = `
        import { FleetManager } from ${JSON.stringify(moduleUrl)};
        const manager = new FleetManager({ rootDir: ${JSON.stringify(rootDir)} });
        try {
          process.stdout.write('FLEET_REGISTRY_RENAME_ATTEMPTING\\n');
          const updated = manager.renameWorkspace(${JSON.stringify(workspace.id)}, 'after-rename', 'operator');
          process.stdout.write('FLEET_REGISTRY_RENAMED:' + updated.name + '\\n');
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
      await waitForMarker(writer, 'FLEET_REGISTRY_RENAME_ATTEMPTING\n', () => writerStderr);
      const writerMarker = waitForMarker(writer, 'FLEET_REGISTRY_RENAMED:after-rename\n', () => writerStderr);
      const writerExit = waitForExit(writer);

      await new Promise((resolve) => setTimeout(resolve, 150));
      assert.equal(writer.exitCode, null, 'the competing registry writer must remain blocked on the audit lease');
      assert.equal(
        loadFleetWorkspaces(rootDir).find((entry) => entry.id === workspace.id)?.name,
        'before-rename',
        'the registry must not change while another process owns the audit lease',
      );

      writeFileSync(releasePath, 'release');
      const output = await writerMarker;
      assert.match(output, /FLEET_REGISTRY_RENAMED:after-rename/);
      const exit = await writerExit;
      assert.equal(exit.code, 0, 'rename writer must exit successfully after the lease is released');
      assert.equal(
        loadFleetWorkspaces(rootDir).find((entry) => entry.id === workspace.id)?.name,
        'after-rename',
      );
      const events = readFleetAuditEvents(rootDir);
      const relevant = events.filter((event) =>
        event.action.startsWith('test.registry-lock-holder.') ||
        event.action === 'workspace.rename.requested' ||
        event.action === 'workspace.rename.applied',
      );
      assert.deepEqual(relevant.map((event) => event.action), [
        'test.registry-lock-holder.requested',
        'test.registry-lock-holder.applied',
        'workspace.rename.requested',
        'workspace.rename.applied',
      ]);
      assert.equal(relevant[2].detail?.transactionId, relevant[3].detail?.transactionId);
      assert.equal(verifyFleetAuditLog(rootDir).ok, true);
    } finally {
      if (writer && writer.exitCode === null && writer.signalCode === null) writer.kill();
      if (holder.exitCode === null && holder.signalCode === null) holder.kill();
      await Promise.allSettled([...(writer ? [waitForExit(writer)] : []), waitForExit(holder)]);
    }
  });
});
