import { execFileSync } from 'node:child_process';

const windowsTrackedTrees = new Map();
const windowsTreeInspectionErrors = new Map();
const WINDOWS_PROCESS_QUERY_TIMEOUT_MS = 5_000;

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error?.code === 'ESRCH') return false;
    if (error?.code === 'EPERM') return true;
    throw error;
  }
}

function readWindowsProcessTreePids(rootPid) {
  // Windows has no POSIX process groups. Snapshot the parent graph before
  // terminating Electron so renderer/GPU descendants remain verifiable.
  const script = [
    '$rootPid = ' + rootPid,
    '$processes = @(Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId -ErrorAction Stop)',
    '$ids = New-Object "System.Collections.Generic.HashSet[int]"',
    '[void]$ids.Add([int]$rootPid)',
    '$changed = $true',
    'while ($changed) { $changed = $false; foreach ($item in $processes) { $candidate = [int]$item.ProcessId; $parent = [int]$item.ParentProcessId; if ($ids.Contains($parent) -and -not $ids.Contains($candidate)) { [void]$ids.Add($candidate); $changed = $true } } }',
    'foreach ($candidate in $ids) { [Console]::Out.WriteLine($candidate.ToString()) }',
  ].join('; ');
  const output = execFileSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: WINDOWS_PROCESS_QUERY_TIMEOUT_MS,
    maxBuffer: 2 * 1024 * 1024,
  });
  const pids = new Set(output.split(/\r?\n/).map((value) => Number(value.trim()))
    .filter((value) => Number.isSafeInteger(value) && value > 0));
  pids.add(rootPid);
  return pids;
}

function captureWindowsProcessTree(rootPid) {
  const known = windowsTrackedTrees.get(rootPid) ?? new Set([rootPid]);
  try {
    for (const pid of readWindowsProcessTreePids(rootPid)) known.add(pid);
    windowsTreeInspectionErrors.delete(rootPid);
  } catch (error) {
    // An unobservable tree must never be reported as successfully cleaned up.
    windowsTreeInspectionErrors.set(rootPid, error);
  }
  windowsTrackedTrees.set(rootPid, known);
  return known;
}

function windowsProcessTreeExists(rootPid) {
  const pids = captureWindowsProcessTree(rootPid);
  if (windowsTreeInspectionErrors.has(rootPid)) return true;
  return [...pids].some(isProcessAlive);
}

function taskkillWindowsPid(pid, includeTree) {
  const args = ['/PID', String(pid)];
  if (includeTree) args.push('/T');
  args.push('/F');
  try {
    execFileSync('taskkill.exe', args, {
      windowsHide: true,
      timeout: WINDOWS_PROCESS_QUERY_TIMEOUT_MS,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

export function processGroupExists(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (process.platform === 'win32') return windowsProcessTreeExists(pid);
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
  if (!Number.isInteger(pid) || pid <= 0) return true;
  const deadline = Date.now() + Math.max(0, Number(timeoutMs) || 0);
  const interval = Math.max(1, Number(pollIntervalMs) || 100);

  if (process.platform === 'win32') {
    const pids = captureWindowsProcessTree(pid);
    const inspectionError = windowsTreeInspectionErrors.get(pid);
    if (inspectionError) {
      throw new Error('Unable to verify the Windows Electron process tree: ' +
        (inspectionError instanceof Error ? inspectionError.message : String(inspectionError)));
    }
    while ([...pids].some(isProcessAlive)) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return false;
      await new Promise((resolve) => setTimeout(resolve, Math.min(interval, remaining)));
    }
    windowsTrackedTrees.delete(pid);
    windowsTreeInspectionErrors.delete(pid);
    return true;
  }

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
  if (process.platform === 'win32') {
    const rootPid = proc.pid;
    const pids = captureWindowsProcessTree(rootPid);
    // Node's Windows process.kill targets one PID. taskkill /T terminates
    // the full tree, even if the Electron leader exits before its children.
    if (!taskkillWindowsPid(rootPid, true)) {
      for (const pid of [...pids].sort((a, b) => b - a)) {
        if (isProcessAlive(pid) && !taskkillWindowsPid(pid, true)) {
          try { process.kill(pid, 'SIGKILL'); } catch (error) {
            if (error?.code !== 'ESRCH' && error?.code !== 'EPERM') throw error;
          }
        }
      }
    }
    captureWindowsProcessTree(rootPid);
    return;
  }
  try {
    process.kill(-proc.pid, signal);
  } catch (error) {
    if (error?.code !== 'ESRCH') {
      try { proc.kill(signal); } catch { /* process may already be gone */ }
    }
  }
}
