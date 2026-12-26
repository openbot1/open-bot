import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { fakeMachineProfile } from '../packages/core/dist/compute/probe.js';
import {
  FleetManager,
  loadFleetWorkspaces,
  withFleetAuditTransactionAsync,
} from '../packages/core/dist/fleet/index.js';

function withTempRoot(run) {
  const rootDir = mkdtempSync(join(tmpdir(), 'open-bot-fleet-create-remove-lock-'));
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
  return new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
}

test('FleetManager.createWorkspace does not publish registry or data root before acquiring the audit lease', async () => {
  await withTempRoot(async (rootDir) => {
    const moduleUrl = new URL('../packages/core/dist/fleet/index.js', import.meta.url).href;
    const setup = new FleetManager({
      rootDir,
      probeFn: async () => fakeMachineProfile(),
    });
    let holder;
    let writer;

    try {
      await setup.createWorkspace({
        id: 'create-lock-seed',
        name: 'create-lock-seed',
        osUser: 'create-lock-seed',
      }, 'fixture');
      const registryPath = join(rootDir, 'fleet.json');
      const registryBefore = readFileSync(registryPath, 'utf8');
      const createdRoot = join(rootDir, 'workspaces', 'create-lock-target');
      const releasePath = join(rootDir, 'release-create-audit-holder');

      const holderSource = [
        "import { existsSync } from 'node:fs';",
        'import { withFleetAuditTransactionAsync } from ' + JSON.stringify(moduleUrl) + ';',
        'await withFleetAuditTransactionAsync(' + JSON.stringify(rootDir) + ', { actor: "lock-holder", action: "test.lock-holder", target: "workspace-create" }, async () => {',
        "  process.stdout.write('FLEET_CREATE_AUDIT_LOCK_HELD\\n');",
        '  const deadline = Date.now() + 30000;',
        '  while (!existsSync(' + JSON.stringify(releasePath) + ')) {',
        "    if (Date.now() >= deadline) throw new Error('test did not release workspace-create audit lease');",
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
      await waitForMarker(holder, 'FLEET_CREATE_AUDIT_LOCK_HELD\n', () => holderStderr);

      const writerSource = [
        'import { fakeMachineProfile } from ' + JSON.stringify(new URL('../packages/core/dist/compute/probe.js', import.meta.url).href) + ';',
        'import { FleetManager } from ' + JSON.stringify(moduleUrl) + ';',
        'const manager = new FleetManager({ rootDir: ' + JSON.stringify(rootDir) + ', probeFn: async () => fakeMachineProfile() });',
        "process.stdout.write('FLEET_CREATE_ATTEMPTING\\n');",
        "const result = await manager.createWorkspace({ id: 'create-lock-target', name: 'created-after-audit-lease', osUser: 'create-lock-target' }, 'operator');",
        "process.stdout.write('FLEET_CREATE_RESULT ' + JSON.stringify({ id: result.id }) + '\\n');",
        "process.stdout.write('FLEET_CREATE_COMPLETED\\n');",
        'await manager.dispose();',
      ].join('\n');
      writer = spawn(process.execPath, ['--input-type=module', '-e', writerSource], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let writerStderr = '';
      writer.stderr.setEncoding('utf8');
      writer.stderr.on('data', (chunk) => { writerStderr += chunk; });
      await waitForMarker(writer, 'FLEET_CREATE_ATTEMPTING\n', () => writerStderr);
      const writerExit = waitForExit(writer);

      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(writer.exitCode, null, 'createWorkspace writer must remain blocked while another process owns the audit lease');
      assert.equal(readFileSync(registryPath, 'utf8'), registryBefore, 'registry must remain byte-for-byte unchanged while locked');
      assert.equal(existsSync(createdRoot), false, 'new workspace data root must not be created before the audit lease is acquired');
      const auditWhileLocked = readFileSync(join(rootDir, 'fleet.jsonl'), 'utf8');
      const targetCreateEvents = auditWhileLocked.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line)).filter((event) => (
        event.action.startsWith('workspace.create.') && event.target === 'workspace:create-lock-target'
      ));
      assert.deepEqual(targetCreateEvents, [], 'no create audit transaction may be published before lock acquisition');

      writeFileSync(releasePath, 'release');
      const output = await waitForMarker(writer, 'FLEET_CREATE_COMPLETED\n', () => writerStderr);
      const resultLine = output.split(/\r?\n/).find((line) => line.startsWith('FLEET_CREATE_RESULT '));
      assert.ok(resultLine, 'create child must return the created workspace identity');
      assert.equal(JSON.parse(resultLine.slice('FLEET_CREATE_RESULT '.length)).id, 'create-lock-target');
      const exit = await writerExit;
      assert.equal(exit.code, 0, 'createWorkspace child must finish after audit lease release; stderr: ' + writerStderr);

      const created = loadFleetWorkspaces(rootDir).find((workspace) => workspace.id === 'create-lock-target');
      assert.ok(created, 'workspace registry entry must appear after lease release');
      assert.equal(created.name, 'created-after-audit-lease');
      assert.equal(existsSync(createdRoot), true, 'workspace data root must be created after lease release');
      const events = setup.listAudit().slice(-4);
      assert.deepEqual(events.map((event) => event.action), [
        'test.lock-holder.requested',
        'test.lock-holder.applied',
        'workspace.create.requested',
        'workspace.create.applied',
      ]);
      assert.equal(events[2].detail?.transactionId, events[3].detail?.transactionId);
      assert.equal(setup.verifyAudit().ok, true, 'the resulting audit hash chain must verify');
    } finally {
      if (writer && writer.exitCode === null && writer.signalCode === null) writer.kill();
      if (holder && holder.exitCode === null && holder.signalCode === null) holder.kill();
      await Promise.allSettled([
        ...(writer ? [waitForExit(writer)] : []),
        ...(holder ? [waitForExit(holder)] : []),
      ]);
      await setup.dispose();
    }
  });
});

test('FleetManager.removeWorkspace does not remove registry or data before acquiring the audit lease', async () => {
  await withTempRoot(async (rootDir) => {
    const moduleUrl = new URL('../packages/core/dist/fleet/index.js', import.meta.url).href;
    const setup = new FleetManager({
      rootDir,
      probeFn: async () => fakeMachineProfile(),
    });
    let holder;
    let writer;

    try {
      const workspace = await setup.createWorkspace({
        id: 'remove-lock-target',
        name: 'remove-lock-target',
        osUser: 'remove-lock-target',
      }, 'fixture');
      const registryPath = join(rootDir, 'fleet.json');
      const registryBefore = readFileSync(registryPath, 'utf8');
      const retainedFile = join(workspace.rootDir, 'remove-after-audit-lease.txt');
      writeFileSync(retainedFile, 'workspace-remove-payload\\n', 'utf8');
      const rootBefore = readdirSync(workspace.rootDir);
      const fileBefore = readFileSync(retainedFile, 'utf8');
      const releasePath = join(rootDir, 'release-remove-audit-holder');

      const holderSource = [
        "import { existsSync } from 'node:fs';",
        'import { withFleetAuditTransactionAsync } from ' + JSON.stringify(moduleUrl) + ';',
        'await withFleetAuditTransactionAsync(' + JSON.stringify(rootDir) + ', { actor: "lock-holder", action: "test.lock-holder", target: "workspace-remove" }, async () => {',
        "  process.stdout.write('FLEET_REMOVE_AUDIT_LOCK_HELD\\n');",
        '  const deadline = Date.now() + 30000;',
        '  while (!existsSync(' + JSON.stringify(releasePath) + ')) {',
        "    if (Date.now() >= deadline) throw new Error('test did not release workspace-remove audit lease');",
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
      await waitForMarker(holder, 'FLEET_REMOVE_AUDIT_LOCK_HELD\n', () => holderStderr);

      const writerSource = [
        'import { FleetManager } from ' + JSON.stringify(moduleUrl) + ';',
        'const manager = new FleetManager({ rootDir: ' + JSON.stringify(rootDir) + ' });',
        "process.stdout.write('FLEET_REMOVE_ATTEMPTING\\n');",
        "manager.removeWorkspace('remove-lock-target', 'operator', { deleteData: true });",
        "process.stdout.write('FLEET_REMOVE_COMPLETED\\n');",
        'await manager.dispose();',
      ].join('\n');
      writer = spawn(process.execPath, ['--input-type=module', '-e', writerSource], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let writerStderr = '';
      writer.stderr.setEncoding('utf8');
      writer.stderr.on('data', (chunk) => { writerStderr += chunk; });
      await waitForMarker(writer, 'FLEET_REMOVE_ATTEMPTING\n', () => writerStderr);
      const completed = waitForMarker(writer, 'FLEET_REMOVE_COMPLETED\n', () => writerStderr);
      const writerExit = waitForExit(writer);

      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(writer.exitCode, null, 'removeWorkspace writer must remain blocked while another process owns the audit lease');
      assert.equal(readFileSync(registryPath, 'utf8'), registryBefore, 'registry must remain byte-for-byte unchanged while locked');
      assert.equal(existsSync(workspace.rootDir), true, 'workspace data root must remain present while locked');
      assert.deepEqual(readdirSync(workspace.rootDir), rootBefore, 'workspace data contents must remain unchanged while locked');
      assert.equal(readFileSync(retainedFile, 'utf8'), fileBefore, 'workspace data file bytes must remain unchanged while locked');

      writeFileSync(releasePath, 'release');
      await completed;
      const exit = await writerExit;
      assert.equal(exit.code, 0, 'removeWorkspace child must finish after audit lease release; stderr: ' + writerStderr);

      assert.equal(loadFleetWorkspaces(rootDir).some((entry) => entry.id === 'remove-lock-target'), false);
      assert.equal(existsSync(workspace.rootDir), false, 'deleteData=true must remove workspace data root only after lease release');
      const events = setup.listAudit().slice(-4);
      assert.deepEqual(events.map((event) => event.action), [
        'test.lock-holder.requested',
        'test.lock-holder.applied',
        'workspace.remove.requested',
        'workspace.remove.applied',
      ]);
      assert.equal(events[2].detail?.transactionId, events[3].detail?.transactionId);
      assert.equal(setup.verifyAudit().ok, true, 'the resulting audit hash chain must verify');
    } finally {
      if (writer && writer.exitCode === null && writer.signalCode === null) writer.kill();
      if (holder && holder.exitCode === null && holder.signalCode === null) holder.kill();
      await Promise.allSettled([
        ...(writer ? [waitForExit(writer)] : []),
        ...(holder ? [waitForExit(holder)] : []),
      ]);
      await setup.dispose();
    }
  });
});
