import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { fakeMachineProfile } from '../packages/core/dist/compute/probe.js';
import {
  FleetManager,
  saveFleetWorkspaces,
  setFleetWorkspaceStatus,
  withFleetAuditTransactionAsync,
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

async function assertRegistryMutationWaitsForAuditLease({
  name,
  method,
  args,
  auditAction,
  seedMember = false,
  suspendBefore = false,
  verifyState,
}) {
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
        name: 'audit-lock-workspace',
        osUser: 'audit-lock-workspace',
      }, 'fixture');
      if (seedMember) {
        manager.addMember(workspace.id, { userId: 'bob', role: 'member' }, 'fixture');
      }
      if (suspendBefore) {
        saveFleetWorkspaces(
          rootDir,
          setFleetWorkspaceStatus(manager.listWorkspaces(), workspace.id, 'suspended'),
        );
      }

      const registryPath = join(rootDir, 'fleet.json');
      const registryBefore = readFileSync(registryPath, 'utf8');
      const resolvedArgs = args.map((value) => value === 'workspace-id-placeholder' ? workspace.id : value);
      const releasePath = join(rootDir, 'release-registry-audit-holder');

      const holderSource = [
        "import { existsSync } from 'node:fs';",
        'import { withFleetAuditTransactionAsync } from ' + JSON.stringify(moduleUrl) + ';',
        'await withFleetAuditTransactionAsync(' + JSON.stringify(rootDir) + ', { actor: "lock-holder", action: "test.lock-holder", target: "fleet-registry" }, async () => {',
        "  process.stdout.write('FLEET_MANAGER_LOCK_HELD\\n');",
        '  const deadline = Date.now() + 15000;',
        '  while (!existsSync(' + JSON.stringify(releasePath) + ')) {',
        "    if (Date.now() >= deadline) throw new Error('test did not release registry audit lease');",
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
      await waitForMarker(holder, 'FLEET_MANAGER_LOCK_HELD\n', () => holderStderr);

      const writerSource = [
        'import { FleetManager } from ' + JSON.stringify(moduleUrl) + ';',
        'const manager = new FleetManager({ rootDir: ' + JSON.stringify(rootDir) + ' });',
        "process.stdout.write('FLEET_MANAGER_MUTATION_ATTEMPTING\\n');",
        'await manager.' + method + '(...' + JSON.stringify(resolvedArgs) + ');',
        "process.stdout.write('FLEET_MANAGER_MUTATION_COMPLETED\\n');",
        'await manager.dispose();',
      ].join('\n');
      writer = spawn(process.execPath, ['--input-type=module', '-e', writerSource], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let writerStderr = '';
      writer.stderr.setEncoding('utf8');
      writer.stderr.on('data', (chunk) => { writerStderr += chunk; });
      await waitForMarker(writer, 'FLEET_MANAGER_MUTATION_ATTEMPTING\n', () => writerStderr);
      const completed = waitForMarker(writer, 'FLEET_MANAGER_MUTATION_COMPLETED\n', () => writerStderr);
      const writerExit = waitForExit(writer);

      await new Promise((resolve) => setTimeout(resolve, 150));
      assert.equal(writer.exitCode, null, name + ': writer must wait for the audit lease');
      assert.equal(
        readFileSync(registryPath, 'utf8'),
        registryBefore,
        name + ': registry must remain byte-for-byte unchanged while the lease is held',
      );

      writeFileSync(releasePath, 'release');
      await completed;
      const exit = await writerExit;
      assert.equal(exit.code, 0, name + ': writer must complete after lease release; stderr: ' + writerStderr);

      const current = manager.getWorkspace(workspace.id);
      verifyState(current);
      const events = manager.listAudit().slice(-4);
      assert.deepEqual(events.map((event) => event.action), [
        'test.lock-holder.requested',
        'test.lock-holder.applied',
        auditAction + '.requested',
        auditAction + '.applied',
      ], name + ': audit intent and resolution must bracket the mutation');
      assert.equal(events[2].detail?.transactionId, events[3].detail?.transactionId);
      assert.equal(manager.verifyAudit().ok, true, name + ': the resulting audit hash chain must verify');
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
}

test('FleetManager.addMember waits for the shared audit lease before changing the registry', async () => {
  await assertRegistryMutationWaitsForAuditLease({
    name: 'addMember',
    method: 'addMember',
    args: ['workspace-id-placeholder', { userId: 'carol', role: 'member' }, 'operator'],
    auditAction: 'member.add',
    verifyState: (workspace) => {
      assert.deepEqual(workspace.members.map((member) => member.userId), ['carol']);
    },
  });
});

test('FleetManager.setMemberRole waits for the shared audit lease before changing a member role', async () => {
  await assertRegistryMutationWaitsForAuditLease({
    name: 'setMemberRole',
    method: 'setMemberRole',
    args: ['workspace-id-placeholder', 'bob', 'admin', 'operator'],
    auditAction: 'member.set-role',
    seedMember: true,
    verifyState: (workspace) => {
      assert.equal(workspace.members.find((member) => member.userId === 'bob')?.role, 'admin');
    },
  });
});

test('FleetManager.removeMember waits for the shared audit lease before removing a member', async () => {
  await assertRegistryMutationWaitsForAuditLease({
    name: 'removeMember',
    method: 'removeMember',
    args: ['workspace-id-placeholder', 'bob', 'operator'],
    auditAction: 'member.remove',
    seedMember: true,
    verifyState: (workspace) => {
      assert.equal(workspace.members.some((member) => member.userId === 'bob'), false);
    },
  });
});

test('FleetManager.activateWorkspace waits for the shared audit lease before reactivating a workspace', async () => {
  await assertRegistryMutationWaitsForAuditLease({
    name: 'activateWorkspace',
    method: 'activateWorkspace',
    args: ['workspace-id-placeholder', 'operator'],
    auditAction: 'workspace.activate',
    suspendBefore: true,
    verifyState: (workspace) => {
      assert.equal(workspace.status, 'active');
    },
  });
});
