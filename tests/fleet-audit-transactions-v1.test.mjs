import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  appendFleetAuditEvent,
  readFleetAuditEvents,
  verifyFleetAuditLog,
  withFleetAuditTransaction,
  withFleetAuditTransactionAsync,
} from '../packages/core/dist/fleet/index.js';

function withTempRoot(run) {
  const rootDir = mkdtempSync(join(tmpdir(), 'open-bot-fleet-audit-tx-'));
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

test('fleet audit transaction: synchronous success records requested then applied with one transaction id', () => {
  withTempRoot((rootDir) => {
    const result = withFleetAuditTransaction(
      rootDir,
      { actor: 'operator', action: 'workspace.rename', target: 'workspace:one', detail: { name: 'renamed' } },
      () => {
        const lockPath = join(rootDir, 'fleet.jsonl.lock');
        assert.equal(existsSync(lockPath), true, 'the lease uses a separate .lock file');
        const firstLine = readFileSync(join(rootDir, 'fleet.jsonl'), 'utf8').trim().split('\\n')[0];
        const event = JSON.parse(firstLine);
        assert.match(event.id, /^audit-/);
        assert.equal(event.action, 'workspace.rename.requested');
        return 'done';
      },
    );
    assert.equal(result, 'done');
    assert.equal(existsSync(join(rootDir, 'fleet.jsonl.lock')), false, 'the lease is released after the transaction');
    const events = readFleetAuditEvents(rootDir);
    assert.deepEqual(events.map((event) => event.action), [
      'workspace.rename.requested',
      'workspace.rename.applied',
    ]);
    assert.equal(events[0].detail?.phase, 'requested');
    assert.equal(events[1].detail?.phase, 'applied');
    assert.equal(events[0].detail?.transactionId, events[1].detail?.transactionId);
    assert.equal(verifyFleetAuditLog(rootDir).ok, true);
  });
});

test('fleet audit transaction: callback failure records failed but does not claim rollback', () => {
  withTempRoot((rootDir) => {
    let sideEffectApplied = false;
    assert.throws(
      () => withFleetAuditTransaction(
        rootDir,
        { actor: 'operator', action: 'service.start', target: 'workspace:one' },
        () => {
          sideEffectApplied = true;
          throw new Error('simulated service error after side effect');
        },
      ),
      /simulated service error after side effect/,
    );
    assert.equal(sideEffectApplied, true, 'a failed callback may have performed a partial external side effect');
    const events = readFleetAuditEvents(rootDir);
    assert.deepEqual(events.map((event) => event.action), [
      'service.start.requested',
      'service.start.failed',
    ]);
    assert.equal(events[0].detail?.transactionId, events[1].detail?.transactionId);
    assert.equal(verifyFleetAuditLog(rootDir).ok, true);
  });
});

test('fleet audit transaction: asynchronous success holds the write protocol through await', async () => {
  await withTempRoot(async (rootDir) => {
    const result = await withFleetAuditTransactionAsync(
      rootDir,
      { actor: 'operator', action: 'service.stop', target: 'workspace:one' },
      async () => {
        await Promise.resolve();
        return 7;
      },
    );
    assert.equal(result, 7);
    const events = readFleetAuditEvents(rootDir);
    assert.deepEqual(events.map((event) => event.action), [
      'service.stop.requested',
      'service.stop.applied',
    ]);
    assert.equal(events[0].detail?.transactionId, events[1].detail?.transactionId);
    assert.equal(verifyFleetAuditLog(rootDir).ok, true);
  });
});
test('fleet audit transaction: competing OS process waits for an async writer and then appends in sequence', async () => {
  await withTempRoot(async (rootDir) => {
    const auditModuleUrl = new URL('../packages/core/dist/fleet/index.js', import.meta.url).href;
    const childSource = `
      import { withFleetAuditTransactionAsync } from ${JSON.stringify(auditModuleUrl)};
      const rootDir = ${JSON.stringify(rootDir)};
      await withFleetAuditTransactionAsync(
        rootDir,
        { actor: 'child-process', action: 'workspace.create', target: 'workspace:child' },
        async () => {
          process.stdout.write('AUDIT_LOCK_HELD\\n');
          await new Promise((resolve) => setTimeout(resolve, 300));
        },
      );
    `;
    const child = spawn(process.execPath, ['--input-type=module', '-e', childSource], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    const childExit = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => {
        if (code === 0) resolve({ code, signal });
        else reject(new Error(`child transaction failed (code=${code}, signal=${signal}): ${stderr}`));
      });
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderr += chunk; });

    let output = '';
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('child process did not acquire the Fleet audit lock in time: ' + stderr));
      }, 5_000);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        output += chunk;
        if (output.includes('AUDIT_LOCK_HELD\n')) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once('exit', (code, signal) => {
        if (!output.includes('AUDIT_LOCK_HELD\n')) {
          clearTimeout(timer);
          reject(new Error(`child exited before lock marker (code=${code}, signal=${signal}): ${stderr}`));
        }
      });
    });

    const waitingStartedAt = Date.now();
    appendFleetAuditEvent(rootDir, {
      actor: 'parent-process',
      action: 'workspace.rename',
      target: 'workspace:parent',
    });
    const waitedMs = Date.now() - waitingStartedAt;
    assert.ok(waitedMs >= 150, `parent writer should wait for the child lock, waited only ${waitedMs}ms`);

    const exit = await childExit;
    assert.equal(exit.code, 0);
    const events = readFleetAuditEvents(rootDir);
    assert.deepEqual(events.map((event) => event.seq), [1, 2, 3]);
    assert.deepEqual(events.map((event) => event.action), [
      'workspace.create.requested',
      'workspace.create.applied',
      'workspace.rename',
    ]);
    assert.equal(verifyFleetAuditLog(rootDir).ok, true);
  });
});


test('fleet audit transaction: a killed OS process owner is reclaimed without losing the next audit write', async () => {
  await withTempRoot(async (rootDir) => {
    const lockPath = join(rootDir, 'fleet.jsonl.lock');
    const auditModuleUrl = new URL('../packages/core/dist/fleet/index.js', import.meta.url).href;
    const childSource = `
      import { withFleetAuditTransactionAsync } from ${JSON.stringify(auditModuleUrl)};
      await withFleetAuditTransactionAsync(
        ${JSON.stringify(rootDir)},
        { actor: 'child-before-crash', action: 'workspace.create', target: 'workspace:child' },
        async () => {
          process.stdout.write('FLEET_AUDIT_TRANSACTION_HELD\\n');
          await new Promise((resolve) => setTimeout(resolve, 60_000));
        },
      );
    `;
    const child = spawn(process.execPath, ['--input-type=module', '-e', childSource], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    const childExit = new Promise((resolve) => {
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });

    let output = '';
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(
          `child did not acquire Fleet audit lock: ${stderr}`,
        )), 5_000);
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk) => {
          output += chunk;
          if (output.includes('FLEET_AUDIT_TRANSACTION_HELD\n')) {
            clearTimeout(timer);
            resolve();
          }
        });
        child.once('error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
        child.once('exit', (code, signal) => {
          if (!output.includes('FLEET_AUDIT_TRANSACTION_HELD\n')) {
            clearTimeout(timer);
            reject(new Error(`child exited before lock acquisition (code=${code}, signal=${signal}): ${stderr}`));
          }
        });
      });

      const owner = JSON.parse(readFileSync(lockPath, 'utf8'));
      assert.equal(owner.pid, child.pid, 'the published lock owner must identify the live child process');
      assert.equal(owner.hostname, hostname());
      assert.equal(typeof owner.token, 'string');
      assert.equal(child.kill(), true, 'the child holding the lock must be terminable');
      const exit = await childExit;
      assert.ok(exit.code !== 0 || exit.signal, 'the child must have exited before stale-owner recovery');

      appendFleetAuditEvent(rootDir, {
        actor: 'parent-after-crash',
        action: 'workspace.rename',
        target: 'workspace:after-crash',
      });

      assert.equal(existsSync(lockPath), false, 'the stale child lock must be reclaimed and the parent lease released');
      assert.equal(existsSync(`${lockPath}.reaper`), false, 'the reaper lease must also be released');
      const events = readFleetAuditEvents(rootDir);
      assert.deepEqual(events.map((event) => event.action), [
        'workspace.create.requested',
        'workspace.rename',
      ]);
      assert.equal(verifyFleetAuditLog(rootDir).ok, true);
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    }
  });
});

test('fleet audit transaction: a dead local lock owner is reclaimed before mutation', () => {
  withTempRoot((rootDir) => {
    const lockPath = join(rootDir, 'fleet.jsonl.lock');
    writeFileSync(lockPath, JSON.stringify({
      pid: 999999999,
      hostname: hostname(),
      token: 'dead-process-owner-token-00000001',
      acquiredAt: new Date(0).toISOString(),
    }) + '\n', 'utf8');

    appendFleetAuditEvent(rootDir, {
      actor: 'recovered-writer',
      action: 'workspace.rename',
      target: 'workspace:recovered',
    });

    assert.equal(existsSync(lockPath), false, 'the dead-owner lock is removed after recovery');
    assert.deepEqual(readFleetAuditEvents(rootDir).map((event) => event.action), ['workspace.rename']);
    assert.equal(verifyFleetAuditLog(rootDir).ok, true);
  });
});

test('fleet audit transaction: a failed terminal append is surfaced as outcome-unconfirmed', () => {
  withTempRoot((rootDir) => {
    assert.throws(
      () => withFleetAuditTransaction(
        rootDir,
        { actor: 'operator', action: 'workspace.rename', target: 'workspace:one' },
        () => {
          // Simulate another writer or storage fault corrupting the JSONL tail
          // after the durable request but before its terminal phase is appended.
          appendFileSync(join(rootDir, 'fleet.jsonl'), '{invalid-json}\n', 'utf8');
          throw new Error('simulated mutation failure after partial state change');
        },
      ),
      (error) => {
        assert.match(error.message, /failed and its audit outcome is unconfirmed/);
        assert.ok(error.cause instanceof AggregateError);
        assert.match(String(error.cause.errors[0]), /simulated mutation failure/);
        assert.match(error.cause.errors[1].message, /fleet\.jsonl hỏng ở dòng/);
        return true;
      },
    );
  });
});

test('fleet audit transaction async: a failed terminal append is surfaced as outcome-unconfirmed', async () => {
  await withTempRoot(async (rootDir) => {
    await assert.rejects(
      () => withFleetAuditTransactionAsync(
        rootDir,
        { actor: 'operator', action: 'service.stop', target: 'workspace:one' },
        async () => {
          appendFileSync(join(rootDir, 'fleet.jsonl'), '{invalid-json}\n', 'utf8');
          throw new Error('simulated service failure after partial side effect');
        },
      ),
      (error) => {
        assert.match(error.message, /failed and its audit outcome is unconfirmed/);
        assert.ok(error.cause instanceof AggregateError);
        assert.match(String(error.cause.errors[0]), /simulated service failure/);
        assert.match(error.cause.errors[1].message, /fleet\.jsonl hỏng ở dòng/);
        return true;
      },
    );
  });
});


test('a killed OS process owner is reclaimed safely by simultaneous stale-lock reclaimers', async () => {
  await withTempRoot(async (rootDir) => {
    const lockPath = join(rootDir, 'fleet.jsonl.lock');
    const auditModuleUrl = new URL('../packages/core/dist/fleet/index.js', import.meta.url).href;
    const holderSource = `
      import { withFleetAuditTransactionAsync } from ${JSON.stringify(auditModuleUrl)};
      await withFleetAuditTransactionAsync(
        ${JSON.stringify(rootDir)},
        { actor: 'killed-holder', action: 'workspace.create', target: 'workspace:holder' },
        async () => {
          process.stdout.write('CONCURRENT_RECLAIMER_HOLDER_READY');
          await new Promise((resolve) => setTimeout(resolve, 60_000));
        },
      );
    `;
    const holder = spawn(process.execPath, ['--input-type=module', '-e', holderSource], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let holderStderr = '';
    let holderOutput = '';
    holder.stdout.setEncoding('utf8');
    holder.stdout.on('data', (chunk) => { holderOutput += chunk; });
    holder.stderr.setEncoding('utf8');
    holder.stderr.on('data', (chunk) => { holderStderr += chunk; });
    const holderExit = new Promise((resolve) => {
      holder.once('exit', (code, signal) => resolve({ code, signal }));
    });

    const contenders = 4;
    const children = [];
    try {
      const holderDeadline = Date.now() + 5_000;
      while (!holderOutput.includes('CONCURRENT_RECLAIMER_HOLDER_READY') && Date.now() < holderDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.ok(
        holderOutput.includes('CONCURRENT_RECLAIMER_HOLDER_READY'),
        'one child must hold the audit lock before the concurrent reclaimers start: ' + holderStderr,
      );
      const owner = JSON.parse(readFileSync(lockPath, 'utf8'));
      assert.equal(owner.pid, holder.pid);
      assert.equal(owner.hostname, hostname());
      assert.equal(typeof owner.token, 'string');
      assert.equal(holder.kill(), true, 'the lock-owning process must be terminable');
      const killed = await holderExit;
      assert.ok(killed.code !== 0 || killed.signal, 'the lock owner must exit before reclaim begins');

      const goPath = join(rootDir, 'concurrent-reclaimers.go');
      const readyPaths = Array.from({ length: contenders }, (_, index) =>
        join(rootDir, `concurrent-reclaimer-${index}.ready`),
      );

      for (let index = 0; index < contenders; index += 1) {
        const readyPath = readyPaths[index];
        const childSource = `
          import { appendFleetAuditEvent } from ${JSON.stringify(auditModuleUrl)};
          import { existsSync, writeFileSync } from 'node:fs';
          const rootDir = ${JSON.stringify(rootDir)};
          const readyPath = ${JSON.stringify(readyPath)};
          const goPath = ${JSON.stringify(goPath)};
          writeFileSync(readyPath, 'ready');
          const deadline = Date.now() + 10_000;
          while (!existsSync(goPath)) {
            if (Date.now() >= deadline) throw new Error('concurrent-reclaimer barrier timed out');
            await new Promise((resolve) => setTimeout(resolve, 5));
          }
          appendFleetAuditEvent(rootDir, {
            actor: ${JSON.stringify(`concurrent-reclaimer-${index}`)},
            action: 'workspace.rename',
            target: ${JSON.stringify(`workspace:contender-${index}`)},
          });
        `;
        const child = spawn(process.execPath, ['--input-type=module', '-e', childSource], {
          stdio: ['ignore', 'ignore', 'pipe'],
        });
        let stderr = '';
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk) => { stderr += chunk; });
        const exit = new Promise((resolve, reject) => {
          child.once('error', reject);
          child.once('exit', (code, signal) => {
            if (code === 0) resolve({ code, signal });
            else reject(new Error(
              `concurrent reclaimer ${index} failed (code=${code}, signal=${signal}): ${stderr}`,
            ));
          });
        });
        children.push({ child, exit });
      }

      const readyDeadline = Date.now() + 10_000;
      while (!readyPaths.every((readyPath) => existsSync(readyPath)) && Date.now() < readyDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.equal(
        readyPaths.every((readyPath) => existsSync(readyPath)),
        true,
        'all independent writers must reach the barrier before stale-lock reclamation starts',
      );

      writeFileSync(goPath, 'go');
      await Promise.all(children.map((entry) => entry.exit));

      assert.equal(existsSync(lockPath), false, 'the primary lock must be released');
      assert.equal(existsSync(`${lockPath}.reaper`), false, 'the reaper lease must be released');
      const events = readFleetAuditEvents(rootDir);
      assert.deepEqual(events.map((event) => event.seq), [1, 2, 3, 4, 5]);
      assert.equal(events[0].action, 'workspace.create.requested', 'the killed transaction intent remains visible');
      assert.deepEqual(
        new Set(events.slice(1).map((event) => event.target)),
        new Set(Array.from({ length: contenders }, (_, index) => `workspace:contender-${index}`)),
        'each simultaneous contender must append exactly one audit event',
      );
      assert.equal(verifyFleetAuditLog(rootDir).ok, true, 'the recovered log must retain a valid hash chain');
    } finally {
      for (const entry of children) {
        if (entry.child.exitCode === null && entry.child.signalCode === null) entry.child.kill();
      }
      if (holder.exitCode === null && holder.signalCode === null) holder.kill();
    }
  });
});


test('a killed reaper-owner process keeps writes fail-closed until manual recovery', async () => {
  await withTempRoot(async (rootDir) => {
    const lockPath = join(rootDir, 'fleet.jsonl.lock');
    const reaperLockPath = `${lockPath}.reaper`;
    const auditPath = join(rootDir, 'fleet.jsonl');
    const auditModuleUrl = new URL('../packages/core/dist/fleet/index.js', import.meta.url).href;
    const fileLockModuleUrl = new URL('../packages/core/dist/fleet/fileLock.js', import.meta.url).href;
    writeFileSync(lockPath, JSON.stringify({
      pid: 999999999,
      hostname: hostname(),
      token: 'dead-primary-lock-owner-token-00000001',
      acquiredAt: new Date(0).toISOString(),
    }) + '\n', 'utf8');

    const holderSource = `
      import { withFleetFileLockAsync } from ${JSON.stringify(fileLockModuleUrl)};
      await withFleetFileLockAsync(${JSON.stringify(reaperLockPath)}, async () => {
        process.stdout.write('FLEET_REAPER_OWNER_HELD');
        await new Promise((resolve) => setTimeout(resolve, 60_000));
      });
    `;
    const holder = spawn(process.execPath, ['--input-type=module', '-e', holderSource], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let holderOutput = '';
    let holderStderr = '';
    holder.stdout.setEncoding('utf8');
    holder.stdout.on('data', (chunk) => { holderOutput += chunk; });
    holder.stderr.setEncoding('utf8');
    holder.stderr.on('data', (chunk) => { holderStderr += chunk; });
    const holderExit = new Promise((resolve, reject) => {
      holder.once('error', reject);
      holder.once('exit', (code, signal) => resolve({ code, signal }));
    });
    const writers = [];

    async function assertWriterBlocked(label) {
      const attemptMarker = `REAPER_WRITER_ATTEMPTING_${label}`;
      const finishedMarker = `REAPER_WRITER_FINISHED_${label}`;
      const childSource = `
        import { appendFleetAuditEvent } from ${JSON.stringify(auditModuleUrl)};
        process.stdout.write(${JSON.stringify(attemptMarker)}, () => {
          appendFleetAuditEvent(${JSON.stringify(rootDir)}, {
            actor: ${JSON.stringify(`blocked-writer-${label}`)},
            action: 'workspace.rename',
            target: ${JSON.stringify(`workspace:blocked-${label}`)},
          });
          process.stdout.write(${JSON.stringify(finishedMarker)});
        });
      `;
      const child = spawn(process.execPath, ['--input-type=module', '-e', childSource], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let output = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => { output += chunk; });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      const exit = new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', (code, signal) => resolve({ code, signal }));
      });
      writers.push({ child, exit });

      const deadline = Date.now() + 5_000;
      while (!output.includes(attemptMarker) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.ok(
        output.includes(attemptMarker),
        `writer ${label} did not reach the append attempt: ${stderr}`,
      );
      await new Promise((resolve) => setTimeout(resolve, 250));
      assert.equal(
        child.exitCode === null && child.signalCode === null,
        true,
        `writer ${label} must remain blocked while the reaper marker exists: ${output} ${stderr}`,
      );
      assert.equal(output.includes(finishedMarker), false, 'the blocked writer must not append');
      assert.equal(existsSync(auditPath), false, 'no audit event may be written while recovery is unresolved');
      assert.equal(existsSync(reaperLockPath), true, 'the reaper marker must remain present');
      assert.equal(existsSync(lockPath), true, 'the stale primary lock must remain untouched');

      assert.equal(child.kill(), true, `the blocked writer ${label} must be terminable by the test`);
      const result = await exit;
      assert.ok(result.code !== 0 || result.signal, 'the blocked writer was terminated before it could mutate state');
    }

    try {
      const holderDeadline = Date.now() + 5_000;
      while (!holderOutput.includes('FLEET_REAPER_OWNER_HELD') && Date.now() < holderDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.ok(
        holderOutput.includes('FLEET_REAPER_OWNER_HELD'),
        `the child must hold the reaper lease before writers start: ${holderStderr}`,
      );
      const liveOwner = JSON.parse(readFileSync(reaperLockPath, 'utf8'));
      assert.equal(liveOwner.pid, holder.pid);
      assert.equal(liveOwner.hostname, hostname());
      assert.equal(typeof liveOwner.token, 'string');

      await assertWriterBlocked('owner-alive');

      assert.equal(holder.kill(), true, 'the reaper-owner process must be terminable');
      const killed = await holderExit;
      assert.ok(killed.code !== 0 || killed.signal, 'the reaper owner must exit before manual recovery');
      assert.equal(existsSync(reaperLockPath), true, 'a killed reaper owner must leave its marker for operator inspection');
      const orphanedOwner = JSON.parse(readFileSync(reaperLockPath, 'utf8'));
      assert.equal(orphanedOwner.pid, holder.pid);
      assert.equal(orphanedOwner.hostname, hostname());
      assert.equal(orphanedOwner.token, liveOwner.token);

      await assertWriterBlocked('owner-dead');

      // Simulate the documented operator action only after the owner process
      // has exited and both blocked writers have been terminated.
      rmSync(reaperLockPath, { force: true });
      appendFleetAuditEvent(rootDir, {
        actor: 'operator-after-manual-recovery',
        action: 'workspace.rename',
        target: 'workspace:after-reaper-recovery',
      });

      assert.equal(existsSync(lockPath), false, 'the stale primary lock is reclaimed after manual reaper recovery');
      assert.equal(existsSync(reaperLockPath), false, 'the replacement reaper lease is released');
      assert.deepEqual(
        readFleetAuditEvents(rootDir).map((event) => event.action),
        ['workspace.rename'],
        'only the post-recovery mutation may be audited',
      );
      assert.equal(verifyFleetAuditLog(rootDir).ok, true, 'the hash chain remains valid after manual recovery');
    } finally {
      if (holder.exitCode === null && holder.signalCode === null) holder.kill();
      for (const entry of writers) {
        if (entry.child.exitCode === null && entry.child.signalCode === null) entry.child.kill();
      }
      await Promise.allSettled([holderExit, ...writers.map((entry) => entry.exit)]);
    }
  });
});
