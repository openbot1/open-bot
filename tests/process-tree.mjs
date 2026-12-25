/**
 * Shared process-tree lifecycle helpers for real-Electron test harnesses.
 *
 * On POSIX, Electron's renderer/GPU children can outlive the ChildProcess
 * leader. The detached process group is therefore the unit of teardown.
 */
export function processGroupExists(pid) {
  if (process.platform === 'win32' || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    if (error?.code === 'ESRCH') return false;
    if (error?.code === 'EPERM') return true;
    throw error;
  }
}

export async function waitForProcessGroupExit(pid, timeoutMs, pollIntervalMs = 100) {
  if (process.platform === 'win32' || !Number.isInteger(pid) || pid <= 0) return true;
  const deadline = Date.now() + Math.max(0, Number(timeoutMs) || 0);
  const interval = Math.max(1, Number(pollIntervalMs) || 100);
  while (processGroupExists(pid)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return false;
    await new Promise((resolve) => setTimeout(resolve, Math.min(interval, remaining)));
  }
  return true;
}

export function waitForExit(proc, timeoutMs) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      proc.removeListener('exit', onExit);
      resolve(false);
    }, Math.max(0, Number(timeoutMs) || 0));
    proc.once('exit', onExit);
    if (proc.exitCode !== null || proc.signalCode !== null) onExit();
  });
}

export function signalAppProcessTree(proc, signal) {
  if (!proc?.pid) return;
  try {
    if (process.platform === 'win32') {
      if (proc.exitCode === null && proc.signalCode === null) process.kill(proc.pid, signal);
    } else {
      // Signal the detached group even when the Electron leader has exited.
      process.kill(-proc.pid, signal);
    }
  } catch (error) {
    if (error?.code !== 'ESRCH') {
      try { proc.kill(signal); } catch { /* process may already be gone */ }
    }
  }
}
