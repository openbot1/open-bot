import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readDevToolsPort } from './read-devtools-active-port.mjs';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const releaseDir = path.join(repo, 'apps/desktop/release');
const platform = process.platform;
const userDataDir = mkdtempSync(path.join(tmpdir(), 'open-bot-packaged-electron-'));
const deadlineMs = 45_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findMacAppBundle(directory, depth = 0) {
  if (depth > 3) return null;
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name.endsWith('.app')) {
      return path.join(directory, entry.name);
    }
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = findMacAppBundle(path.join(directory, entry.name), depth + 1);
    if (found) return found;
  }
  return null;
}

function locatePackagedApp() {
  if (platform === 'linux') {
    const appDir = path.join(releaseDir, 'linux-unpacked');
    return {
      appDir,
      appPath: path.join(appDir, 'open-bot'),
      resourcesDir: path.join(appDir, 'resources'),
      workingDirectory: appDir,
    };
  }
  if (platform === 'win32') {
    const appDir = path.join(releaseDir, 'win-unpacked');
    return {
      appDir,
      appPath: path.join(appDir, 'open-bot.exe'),
      resourcesDir: path.join(appDir, 'resources'),
      workingDirectory: appDir,
    };
  }
  if (platform === 'darwin') {
    const appBundle = findMacAppBundle(releaseDir);
    assert.ok(appBundle, 'electron-builder must produce an unpacked .app bundle');
    const contentsDir = path.join(appBundle, 'Contents');
    const appDir = path.dirname(appBundle);
    return {
      appDir,
      appPath: path.join(contentsDir, 'MacOS', 'open-bot'),
      resourcesDir: path.join(contentsDir, 'Resources'),
      workingDirectory: path.join(contentsDir, 'MacOS'),
    };
  }
  throw new Error(`Unsupported packaged smoke platform: ${platform}`);
}

const packaged = locatePackagedApp();
const asarPath = path.join(packaged.resourcesDir, 'app.asar');
let packagedEntries = [];
try {
  packagedEntries = readdirSync(packaged.appDir, { withFileTypes: true }).map((entry) => {
    const entryPath = path.join(packaged.appDir, entry.name);
    let details = entry.isDirectory() ? 'directory' : 'other';
    try {
      const info = statSync(entryPath);
      details = entry.isFile()
        ? `file mode=${(info.mode & 0o777).toString(8)} size=${info.size}`
        : entry.isDirectory() ? 'directory' : 'other';
    } catch (error) {
      details = `unstatable: ${error.message}`;
    }
    return `${entry.name} (${details})`;
  });
} catch (error) {
  packagedEntries = [`unable to read package directory: ${error.message}`];
}
let appExecutableInfo = null;
try {
  appExecutableInfo = statSync(packaged.appPath);
} catch {
  // Report the package directory below; do not silently select another binary.
}
assert.ok(
  appExecutableInfo?.isFile(),
  `electron-builder must produce the packaged ${platform} executable at ${packaged.appPath}. Directory entries: ${packagedEntries.join('; ')}`,
);
assert.ok(statSync(asarPath).isFile(), 'the packaged app must contain resources/app.asar');

let child;
let ws;
let nextId = 1;
const pending = new Map();
let stderr = '';


function attachDebugger(url) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(url);
    const timer = setTimeout(() => reject(new Error('DevTools WebSocket did not open')), 5_000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('DevTools WebSocket failed to open'));
    }, { once: true });
    ws.addEventListener('message', (event) => {
      let message;
      try { message = JSON.parse(String(event.data)); }
      catch { return; }
      if (!message.id || !pending.has(message.id)) return;
      const item = pending.get(message.id);
      pending.delete(message.id);
      clearTimeout(item.timer);
      if (message.error) item.reject(new Error(message.error.message ?? 'CDP request failed'));
      else if (message.result?.exceptionDetails) item.reject(new Error('Packaged renderer evaluation threw'));
      else item.resolve(message.result?.result?.value);
    });
  });
}

function evaluate(expression, timeoutMs = 5_000) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Timed out waiting for packaged renderer evaluation'));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({
      id,
      method: 'Runtime.evaluate',
      params: { expression, returnByValue: true, awaitPromise: true },
    }));
  });
}

function waitForExit(proc, timeoutMs) {
  if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      proc.off('exit', onExit);
      resolve(false);
    }, timeoutMs);
    proc.once('exit', onExit);
    if (proc.exitCode !== null || proc.signalCode !== null) onExit();
  });
}

function signalPackagedApp(proc, signal) {
  if (!proc) return;
  if (platform === 'win32') {
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    // Electron starts renderer/GPU/utility descendants. Killing only the
    // parent leaves those children holding Chromium's profile directory.
    try {
      execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
        stdio: 'ignore',
        timeout: 10_000,
        windowsHide: true,
      });
    } catch {
      try { proc.kill(signal); } catch { /* the process may already be gone */ }
    }
    return;
  }
  if (proc.exitCode !== null || proc.signalCode !== null) return;
  try { process.kill(-proc.pid, signal); }
  catch { proc.kill(signal); }
}

try {
  const args = [
    ...(platform === 'linux' ? ['--no-sandbox'] : []),
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--disable-gpu',
  ];
  child = spawn(packaged.appPath, args, {
    cwd: packaged.workingDirectory,
    detached: platform !== 'win32',
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-8_000); });

  const deadline = Date.now() + deadlineMs;
  let targets = null;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      const exitReason = child.exitCode !== null
        ? `code ${child.exitCode}`
        : `signal ${child.signalCode}`;
      throw new Error(`Packaged Electron exited early with ${exitReason}.\n${stderr}`);
    }
    const port = readDevToolsPort(userDataDir);
    if (port !== null) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json/list`);
        if (response.ok) {
          const list = await response.json();
          targets = list.find((target) => target.type === 'page' && target.url.includes('index.html'));
          if (targets) break;
        }
      } catch {
        // Chromium may publish DevToolsActivePort before its page target is ready.
      }
    }
    await sleep(250);
  }
  assert.ok(targets, `Packaged renderer page did not become available within ${deadlineMs}ms on ${platform}.\n${stderr}`);

  await attachDebugger(targets.webSocketDebuggerUrl);
  const readyDeadline = Date.now() + 15_000;
  let state = null;
  let lastEvaluationTimeout = null;
  while (Date.now() < readyDeadline) {
    try {
      state = await evaluate(`(() => ({
        readyState: document.readyState,
        title: document.title,
        rootMounted: Boolean(document.querySelector('#root')?.firstElementChild),
        preloadBridge: Boolean(window.openBot && Object.keys(window.openBot).length > 0),
        location: location.href
      }))()`, Math.min(5_000, Math.max(1, readyDeadline - Date.now())));
      lastEvaluationTimeout = null;
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'Timed out waiting for packaged renderer evaluation') {
        throw error;
      }
      // A slow packaged renderer/CDP response is retried only inside the
      // existing bounded readiness window. Protocol errors still fail closed.
      lastEvaluationTimeout = error;
      await sleep(Math.min(250, Math.max(0, readyDeadline - Date.now())));
      continue;
    }
    if (state?.readyState === 'complete' && state.rootMounted && state.preloadBridge) break;
    await sleep(250);
  }
  assert.ok(
    state,
    `Packaged renderer did not respond to DevTools evaluation within 15 seconds on ${platform}. ${lastEvaluationTimeout?.message ?? 'No renderer evaluation completed.'}\\n${stderr}`,
  );
  assert.equal(state?.readyState, 'complete', 'packaged renderer must finish loading');
  assert.equal(state?.title, 'Open Bot', 'packaged renderer must load the product HTML');
  assert.equal(state?.rootMounted, true, 'React must mount into the packaged renderer');
  assert.equal(state?.preloadBridge, true, 'the context-isolated preload bridge must be exposed');
  console.log(`Packaged ${platform} Electron smoke passed: app.asar, main process, renderer and preload bridge are live.`);
} finally {
  if (ws) {
    try { ws.close(); } catch { /* already closed */ }
  }
  for (const item of pending.values()) {
    clearTimeout(item.timer);
    item.reject(new Error('Packaged app smoke is shutting down'));
  }
  pending.clear();
  signalPackagedApp(child, 'SIGTERM');
  if (child && !(await waitForExit(child, 5_000))) {
    signalPackagedApp(child, 'SIGKILL');
    await waitForExit(child, 5_000);
  }
  rmSync(userDataDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
