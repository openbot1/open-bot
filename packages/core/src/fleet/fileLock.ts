import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const HOSTNAME = os.hostname();
const POLL_MS = 25;
const SYNC_WAIT_TIMEOUT_MS = 15_000;
const ASYNC_WAIT_TIMEOUT_MS = 60_000;
const SYNC_WAIT_CELL = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));

interface LockOwner {
  pid: number;
  hostname: string;
  token: string;
  acquiredAt: string;
}

interface LockLease {
  token: string;
}

function reaperPath(lockPath: string): string {
  return `${lockPath}.reaper`;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EPERM') return true;
    if (code === 'ESRCH') return false;
    // Unknown OS errors are not proof that the process is dead.
    return true;
  }
}

function readOwner(lockPath: string): LockOwner | undefined {
  try {
    const parsed = JSON.parse(fs.readFileSync(lockPath, 'utf8')) as Partial<LockOwner>;
    if (
      !Number.isInteger(parsed.pid) ||
      (parsed.pid ?? 0) <= 0 ||
      typeof parsed.hostname !== 'string' ||
      parsed.hostname.trim().length === 0 ||
      typeof parsed.token !== 'string' ||
      parsed.token.length < 16
    ) return undefined;
    return {
      pid: parsed.pid as number,
      hostname: parsed.hostname,
      token: parsed.token,
      acquiredAt: typeof parsed.acquiredAt === 'string' ? parsed.acquiredAt : '',
    };
  } catch {
    return undefined;
  }
}

function isStaleLock(lockPath: string): boolean {
  try {
    fs.statSync(lockPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }

  const owner = readOwner(lockPath);
  if (!owner) {
    // The lock path is published only after a complete owner record has been
    // fsynced and atomically linked into place. An ownerless/corrupt lock is
    // ambiguous, not proof of a dead creator; fail closed for manual recovery.
    return false;
  }
  if (owner.hostname !== HOSTNAME) return false;
  return !isProcessAlive(owner.pid);
}

function tryReclaimStaleLock(lockPath: string): boolean {
  const reaperLockPath = reaperPath(lockPath);
  // The reaper marker uses the same complete-owner atomic publication as the
  // main lock. A crash leaves inspectable PID/hostname/token metadata rather
  // than an ownerless directory; contenders never steal it automatically.
  const reaperLease = createLease(reaperLockPath);
  if (!reaperLease) return false;

  try {
    // Recheck while holding the reaper lease. This prevents two contenders
    // from deleting a newly acquired live lock after both observed a stale one.
    if (!isStaleLock(lockPath)) return false;
    const quarantine = `${lockPath}.stale-${process.pid}-${randomUUID()}`;
    try {
      fs.renameSync(lockPath, quarantine);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
    try {
      fs.unlinkSync(quarantine);
    } catch (error) {
      // Keep the quarantined lock rather than putting an uncertain lock back
      // into the live path. The next writer will report a timeout clearly.
      throw error;
    }
    return true;
  } finally {
    // Never remove a different lease if an operator or unexpected process
    // changed the marker while this reaper was active.
    releaseLease(reaperLockPath, reaperLease);
  }
}

function createLease(lockPath: string): LockLease | undefined {
  const token = randomUUID();
  const owner: LockOwner = {
    pid: process.pid,
    hostname: HOSTNAME,
    token,
    acquiredAt: new Date().toISOString(),
  };
  // Write and fsync the full owner record before publishing the lock path.
  // A hard link in the same directory is an atomic no-overwrite publication:
  // contenders see either no lock or a complete owner record, never an
  // ownerless lock held open by a paused creator.
  const claimPath = `${lockPath}.claim-${process.pid}-${token}`;
  let fd: number | undefined;
  try {
    fd = fs.openSync(claimPath, 'wx', 0o600);
    fs.writeFileSync(fd, `${JSON.stringify(owner)}\n`, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;

    try {
      fs.linkSync(claimPath, lockPath);
      return { token };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return undefined;
      // If the filesystem cannot provide an atomic hard-link claim, refuse the
      // mutation rather than falling back to a partially published lock.
      throw error;
    }
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* preserve the primary result */ }
    }
    try { fs.unlinkSync(claimPath); } catch { /* an orphan claim is harmless */ }
  }
}

function waitSync(ms: number): void {
  Atomics.wait(SYNC_WAIT_CELL, 0, 0, ms);
}

function ownerIsCurrentProcess(lockPath: string): boolean {
  const owner = readOwner(lockPath);
  return owner?.hostname === HOSTNAME && owner.pid === process.pid;
}

function lockTimeoutError(lockPath: string, timeoutMs: number): Error {
  let ownerText = 'owner metadata unavailable';
  const reaperOwner = readOwner(reaperPath(lockPath));
  const owner = readOwner(lockPath);
  if (reaperOwner) ownerText = `reaper pid ${reaperOwner.pid} on ${reaperOwner.hostname}`;
  else if (owner) ownerText = `pid ${owner.pid} on ${owner.hostname}`;
  return new Error(
    `Timed out after ${timeoutMs}ms waiting for Fleet lock ${path.basename(lockPath)} (${ownerText}). The write was not started; inspect the owner before manual recovery.`,
  );
}

function releaseLease(lockPath: string, lease: LockLease): void {
  const current = readOwner(lockPath);
  if (!current || current.token !== lease.token || current.pid !== process.pid || current.hostname !== HOSTNAME) {
    throw new Error(`Fleet lock ownership changed before release: ${path.basename(lockPath)}.`);
  }
  fs.unlinkSync(lockPath);
}

export function withFleetFileLock<T>(filePath: string, operation: () => T): T {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const deadline = Date.now() + SYNC_WAIT_TIMEOUT_MS;
  for (;;) {
    if (fs.existsSync(reaperPath(filePath))) {
      if (Date.now() >= deadline) throw lockTimeoutError(filePath, SYNC_WAIT_TIMEOUT_MS);
      waitSync(POLL_MS);
      continue;
    }

    const lease = createLease(filePath);
    if (lease) {
      try {
        return operation();
      } finally {
        releaseLease(filePath, lease);
      }
    }

    // Blocking the event loop while an async transaction in this same process
    // owns the lock would prevent that transaction from ever releasing it.
    // Fail closed in this one case; external processes are serialized below.
    if (ownerIsCurrentProcess(filePath)) {
      throw new Error(
        `Fleet lock ${path.basename(filePath)} is already held by an async mutation in this process; nested synchronous mutation was refused to avoid deadlock.`,
      );
    }

    tryReclaimStaleLock(filePath);
    if (Date.now() >= deadline) throw lockTimeoutError(filePath, SYNC_WAIT_TIMEOUT_MS);
    waitSync(POLL_MS);
  }
}

export async function withFleetFileLockAsync<T>(
  filePath: string,
  operation: () => Promise<T>,
): Promise<T> {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const deadline = Date.now() + ASYNC_WAIT_TIMEOUT_MS;
  for (;;) {
    if (fs.existsSync(reaperPath(filePath))) {
      if (Date.now() >= deadline) throw lockTimeoutError(filePath, ASYNC_WAIT_TIMEOUT_MS);
      await new Promise<void>((resolve) => setTimeout(resolve, POLL_MS));
      continue;
    }

    const lease = createLease(filePath);
    if (lease) {
      try {
        return await operation();
      } finally {
        releaseLease(filePath, lease);
      }
    }

    tryReclaimStaleLock(filePath);
    if (Date.now() >= deadline) throw lockTimeoutError(filePath, ASYNC_WAIT_TIMEOUT_MS);
    await new Promise<void>((resolve) => setTimeout(resolve, POLL_MS));
  }
}
