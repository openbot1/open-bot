import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, readdirSync, readSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
function readDevToolsPort(userDataDir) {
  try {
    const contents = readFileSync(path.join(userDataDir, 'DevToolsActivePort'), 'utf8');
    const port = Number.parseInt(contents.split(/\r?\n/, 1)[0] ?? '', 10);
    return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null;
  } catch {
    return null;
  }
}
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const releaseDir = path.join(repo, 'apps/desktop/release');
const platform = process.platform;
const userDataDir = mkdtempSync(path.join(tmpdir(), 'open-bot-packaged-electron-'));
const deadlineMs = 45_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isLinuxElfExecutable(filePath) {
  let descriptor;
  try {
    descriptor = openSync(filePath, 'r');
    const header = Buffer.alloc(4);
    return readSync(descriptor, header, 0, 4, 0) === 4 &&
      header[0] === 0x7f && header[1] === 0x45 &&
      header[2] === 0x4c && header[3] === 0x46;
  } catch {
    return false;
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function findLinuxExecutable(appDir) {
  const entries = readdirSync(appDir);
  const candidates = entries.flatMap((name) => {
    const filePath = path.join(appDir, name);
    try {
      const info = statSync(filePath);
      if (!info.isFile() || (info.mode & 0o111) === 0 || info.size < 50 * 1024 * 1024) return [];
      if (!isLinuxElfExecutable(filePath)) return [];
      return [{ filePath, size: info.size }];
    } catch {
      return [];
    }
  }).sort((a, b) => b.size - a.size);

  assert.ok(
    candidates.length > 0,
    `electron-builder must produce an executable ELF in ${appDir}. Top-level entries: ${entries.join(', ')}`,
  );
  if (candidates.length > 1 && candidates[0].size === candidates[1].size) {
    throw new Error(
      `Ambiguous Linux Electron executables in ${appDir}: ${candidates.map((item) => path.basename(item.filePath)).join(', ')}`,
    );
  }
  console.log(`Selected Linux packaged Electron executable: ${candidates[0].filePath} (${candidates[0].size} bytes)`);
  return candidates[0].filePath;
}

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
      appPath: findLinuxExecutable(appDir),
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
assert.ok(statSync(packaged.appPath).isFile(), `electron-builder must produce the packaged ${platform} executable`);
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

function evaluate(expression) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Timed out waiting for packaged renderer evaluation'));
    }, 5_000);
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
  while (Date.now() < readyDeadline) {
    state = await evaluate(`(() => ({
      readyState: document.readyState,
      title: document.title,
      rootMounted: Boolean(document.querySelector('#root')?.firstElementChild),
      preloadBridge: Boolean(window.openBot && Object.keys(window.openBot).length > 0),
      location: location.href
    }))()`);
    if (state?.readyState === 'complete' && state.rootMounted && state.preloadBridge) break;
    await sleep(250);
  }
  assert.equal(state?.readyState, 'complete', 'packaged renderer must finish loading');
  assert.equal(state?.title, 'Open Bot', 'packaged renderer must load the product HTML');
  assert.equal(state?.rootMounted, true, 'React must mount into the packaged renderer');
  assert.equal(state?.preloadBridge, true, 'the context-isolated preload bridge must be exposed');



  // Exercise the user-visible card, not only the preload method.
  const navOpened = await evaluate(`(() => {
    const menu = document.querySelector('[data-testid="sidebar-nav-menu"]');
    if (!menu) throw new Error('Packaged sidebar navigation menu is missing');
    menu.click();
    return true;
  })()`);
  assert.equal(navOpened, true, 'packaged sidebar navigation menu must open');

  const settingsNavDeadline = Date.now() + 5_000;
  let settingsNavReady = false;
  while (Date.now() < settingsNavDeadline) {
    settingsNavReady = await evaluate(`Boolean(
      document.querySelector('[data-testid="sidebar-nav-dropdown"] [data-nav-key="settings"]')
    )`);
    if (settingsNavReady) break;
    await sleep(100);
  }
  assert.equal(settingsNavReady, true, 'packaged navigation menu must expose Settings');
  await evaluate(`(() => {
    const settings = document.querySelector('[data-testid="sidebar-nav-dropdown"] [data-nav-key="settings"]');
    settings.click();
    return true;
  })()`);

  const settingsDeadline = Date.now() + 20_000;
  let securityTabReady = false;
  while (Date.now() < settingsDeadline) {
    securityTabReady = await evaluate(`Boolean(
      document.querySelector('[data-tab="security"]') &&
      document.querySelector('[data-testid="settings-search"]')
    )`);
    if (securityTabReady) break;
    await sleep(200);
  }
  assert.equal(securityTabReady, true, 'packaged Settings view must render its tab bar and Security tab');
  await evaluate(`(() => {
    const security = document.querySelector('[data-tab="security"]');
    if (!security) throw new Error('Security Settings tab is missing');
    security.click();
    return true;
  })()`);

  const vaultDeadline = Date.now() + 20_000;
  let vaultSection = null;
  while (Date.now() < vaultDeadline) {
    vaultSection = await evaluate(`(() => {
      const section = document.querySelector('[data-section="vault"]');
      if (!section) return null;
      const bounds = section.getBoundingClientRect();
      return {
        title: section.querySelector('h3')?.textContent?.trim() ?? '',
        visible: bounds.width > 0 && bounds.height > 0 && getComputedStyle(section).visibility !== 'hidden',
      };
    })()`);
    if (vaultSection?.title) break;
    await sleep(200);
  }
  assert.ok(vaultSection, 'Settings → Security must render the Vault section');
  assert.ok(vaultSection.title.length > 0, 'Vault section title must be localized and visible');
  assert.equal(vaultSection.visible, true, 'Vault section must be visible in packaged Settings');

  // Navigate through the real desktop sidebar to the Voice sessions workspace,
  // then open the new Voice v26 route through its visible button.
  const voiceMenuOpened = await evaluate(`(() => {
    const menu = document.querySelector('[data-testid="sidebar-nav-menu"]');
    if (!menu) throw new Error('Packaged sidebar navigation menu is missing');
    menu.click();
    return true;
  })()`);
  assert.equal(voiceMenuOpened, true, 'packaged sidebar navigation menu must open for Voice');

  const voiceNavDeadline = Date.now() + 5_000;
  let voiceNavReady = false;
  while (Date.now() < voiceNavDeadline) {
    voiceNavReady = await evaluate(`Boolean(
      document.querySelector('[data-testid="sidebar-nav-dropdown"] [data-nav-key="voice-sessions"]')
    )`);
    if (voiceNavReady) break;
    await sleep(100);
  }
  assert.equal(voiceNavReady, true, 'packaged navigation must expose Voice sessions');
  await evaluate(`(() => {
    const voice = document.querySelector('[data-testid="sidebar-nav-dropdown"] [data-nav-key="voice-sessions"]');
    if (!voice) throw new Error('Voice sessions navigation item is missing');
    voice.click();
    return true;
  })()`);

  const voiceButtonDeadline = Date.now() + 10_000;
  let voiceButtonReady = false;
  while (Date.now() < voiceButtonDeadline) {
    voiceButtonReady = await evaluate(`Boolean(document.querySelector('[data-testid="voice-v26-open"]'))`);
    if (voiceButtonReady) break;
    await sleep(100);
  }
  assert.equal(voiceButtonReady, true, 'packaged Voice sessions panel must expose the Voice v26 entry action');
  await evaluate(`(() => {
    const button = document.querySelector('[data-testid="voice-v26-open"]');
    if (!button || button.disabled) throw new Error('Voice v26 entry action is unavailable');
    button.click();
    return true;
  })()`);

  const voiceWorkspaceDeadline = Date.now() + 10_000;
  let voiceWorkspace = null;
  while (Date.now() < voiceWorkspaceDeadline) {
    voiceWorkspace = await evaluate(`(() => {
      const root = document.querySelector('[data-testid="voice-v26-workspace"]');
      const panel = document.querySelector('[data-testid="voice-status-panel-v26"]');
      const empty = document.querySelector('[data-testid="voice-v26-empty"]');
      return {
        mounted: Boolean(root),
        panel: Boolean(panel),
        emptyText: empty?.textContent?.trim() ?? '',
        emptyRole: empty?.getAttribute('role') ?? '',
        simulationDisclosure: root?.querySelector('[data-testid="voice-v26-simulation-disclosure"]')?.textContent?.trim() ?? '',
        demo: Boolean(root?.querySelector('.voice-v26-demo')),
      };
    })()`);
    if (voiceWorkspace?.mounted && voiceWorkspace?.emptyText) break;
    await sleep(150);
  }
  assert.equal(voiceWorkspace?.mounted, true, 'packaged desktop must mount the Voice v26 workspace route');
  assert.equal(voiceWorkspace?.panel, true, 'Voice v26 workspace must mount its read-only status panel');
  assert.ok(voiceWorkspace?.emptyText.length > 0, 'empty session state must be explicitly visible');
  assert.equal(voiceWorkspace?.emptyRole, 'status', 'empty session state must be announced as a status');
  assert.ok(voiceWorkspace?.simulationDisclosure.length >= 30,
    'Voice v26 simulation disclosure must be visible and non-empty in the selected app locale');
  assert.equal(voiceWorkspace?.demo, false, 'empty host state must never be silently replaced by demo data');

  const voiceApiState = await evaluate(`(async () => {
    const list = window.openBot?.voiceV26List;
    if (typeof list !== 'function') throw new Error('Read-only voiceV26List preload API is missing');
    const rows = await list();
    return {
      array: Array.isArray(rows),
      count: Array.isArray(rows) ? rows.length : -1,
      startApi: typeof window.openBot?.voiceV26Start,
      stopApi: typeof window.openBot?.voiceV26Stop,
    };
  })()`);
  assert.equal(voiceApiState?.array, true, 'Voice v26 list IPC must return an array through the preload bridge');
  assert.equal(voiceApiState?.count, 0, 'isolated packaged profile must start with no Voice v26 sessions');
  assert.equal(voiceApiState?.startApi, 'undefined', 'renderer must not receive a Voice v26 start/control API');
  assert.equal(voiceApiState?.stopApi, 'undefined', 'renderer must not receive a Voice v26 stop/control API');

  console.log(`Packaged ${platform} Electron smoke passed: app.asar, renderer, preload, Security → Vault, and Voice sessions → Voice v26 route with a real read-only empty-state IPC result are live.`);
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
