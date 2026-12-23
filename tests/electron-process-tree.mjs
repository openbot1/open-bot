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

function killWindowsProcessTree(pid) {
  return new Promise((resolve) => {
    const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    killer.once('error', resolve);
    killer.once('exit', resolve);
  });
}

/**
 * Terminate the entire process tree, including descendants that outlive
 * their direct parent. A failure to reap a POSIX process group is surfaced
 * so CI does not report a green test while leaving worker processes behind.
 */
export async function terminateProcessTree(child, {
  termTimeoutMs = 3000,
  killTimeoutMs = 2000,
} = {}) {
  const pid = child?.pid;
  if (!Number.isInteger(pid)) return;

  if (process.platform === 'win32') {
    await killWindowsProcessTree(pid);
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
