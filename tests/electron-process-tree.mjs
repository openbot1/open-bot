import { spawn } from 'node:child_process';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Launch a process in an isolated session on POSIX so all descendants can
 * be terminated as one process group during test teardown.
 */
export function spawnProcessTree(command, args, options = {}) {
  return spawn(command, args, {
    ...options,
    detached: process.platform !== 'win32',
  });
}

function signalProcessGroup(pid, signal) {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if (error?.code !== 'ESRCH') throw error;
  }
}

async function waitForProcessGroupExit(pid, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      process.kill(-pid, 0);
    } catch (error) {
      if (error?.code === 'ESRCH') return true;
      throw error;
    }
    await sleep(100);
  }
  try {
    process.kill(-pid, 0);
    return false;
  } catch (error) {
    if (error?.code === 'ESRCH') return true;
    throw error;
  }
}

/**
 * Run taskkill with explicit success semantics. The spawn seam is injectable
 * so non-zero exits and spawn failures can be tested on every CI platform.
 */
const DEFAULT_TASKKILL_TIMEOUT_MS = 10_000;

export function runTaskkillForProcessTree(
  pid,
  spawnTaskkill = spawn,
  timeoutMs = DEFAULT_TASKKILL_TIMEOUT_MS,
) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
    throw new Error(`taskkill timeout must be between 1 and 120000 ms, got ${String(timeoutMs)}.`);
  }

  return new Promise((resolve, reject) => {
    let killer;
    let settled = false;
    let timer;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };

    try {
      killer = spawnTaskkill('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      finish(new Error(`Failed to start taskkill for process tree ${pid}: ${message}`));
      return;
    }

    timer = setTimeout(() => {
      // A hung taskkill must not hang the application/test teardown forever.
      // Ask Windows to terminate the helper, then surface the unverified tree
      // cleanup as a failure rather than claiming success.
      try {
        killer.kill();
      } catch {
        // The timeout remains a failure even when the helper cannot be killed.
      }
      finish(new Error(
        `taskkill exceeded its deadline after ${timeoutMs} ms for process tree ${pid}.`,
      ));
    }, timeoutMs);

    killer.once('error', (error) => {
      finish(new Error(`Failed to start taskkill for process tree ${pid}: ${error.message}`));
    });
    killer.once('exit', (code, signal) => {
      if (code === 0) {
        finish();
        return;
      }
      finish(new Error(
        `taskkill failed for process tree ${pid} (exit code ${code ?? 'unknown'}, signal ${signal ?? 'none'})`,
      ));
    });
  });
}

async function killWindowsProcessTree(pid, timeoutMs) {
  await runTaskkillForProcessTree(pid, spawn, timeoutMs);
}

/**
 * Terminate a process tree and surface every unverified cleanup result.
 *
 * POSIX signals the dedicated process group, so descendants can still be
 * reaped after the direct parent exits. Windows uses taskkill /T against the
 * supplied root PID; that path requires the root process to remain addressable.
 * If taskkill cannot confirm the tree operation (including a missing root PID),
 * the promise rejects instead of claiming descendant cleanup succeeded. A
 * Windows Job Object is required if callers must reap descendants after root
 * process exit.
 */
export async function terminateProcessTree(child, {
  termTimeoutMs = 3000,
  killTimeoutMs = 2000,
  taskkillTimeoutMs = DEFAULT_TASKKILL_TIMEOUT_MS,
} = {}) {
  const pid = child?.pid;
  if (!Number.isInteger(pid)) return;

  if (process.platform === 'win32') {
    await killWindowsProcessTree(pid, taskkillTimeoutMs);
    return;
  }

  // Signal the group even if the direct parent has already exited; its
  // renderer/GPU/utility descendants may still be running.
  signalProcessGroup(pid, 'SIGTERM');
  if (!(await waitForProcessGroupExit(pid, termTimeoutMs))) {
    signalProcessGroup(pid, 'SIGKILL');
    if (!(await waitForProcessGroupExit(pid, killTimeoutMs))) {
      throw new Error(`Process group ${pid} remained alive after SIGKILL`);
    }
  }
}
