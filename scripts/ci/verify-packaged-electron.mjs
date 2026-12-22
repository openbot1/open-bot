import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, copyFileSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, readSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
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
const packagedCustomCliId = 'packaged-smoke';

// Place deterministic, harmless Node-based CLI probes first on the packaged
// app's PATH. The aliases only receive --version from DetectedEngineRegistry;
// neither the CLI providers nor any external service are launched.
const packagedCliProbeDirectory = path.join(userDataDir, 'engine-cli-probe-bin');
mkdirSync(packagedCliProbeDirectory, { recursive: true });
function installNodeProbeAlias(name) {
  const aliasPath = path.join(
    packagedCliProbeDirectory,
    name + (platform === 'win32' ? '.exe' : ''),
  );
  if (platform === 'win32') copyFileSync(process.execPath, aliasPath);
  else symlinkSync(process.execPath, aliasPath);
  return aliasPath;
}
const packagedDevinProbePath = installNodeProbeAlias('devin');
const packagedAiderProbePath = installNodeProbeAlias('aider');
const packagedEngineProbeSecret = 'open-bot-packaged-engine-probe-secret-sentinel';
const inheritedPath = process.env.PATH ?? process.env.Path ?? '';
const packagedChildEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    !['PATH', 'OPENAI_API_KEY'].includes(key.toUpperCase()),
  ),
);
packagedChildEnv.PATH = [packagedCliProbeDirectory, inheritedPath]
  .filter(Boolean)
  .join(path.delimiter);
// Deliberately set a sentinel: Aider's detector may inspect only the variable
// name/presence. The value must never appear in the renderer or its snapshot.
packagedChildEnv.OPENAI_API_KEY = packagedEngineProbeSecret;

function engineStatusCardTestId(kind) {
  const encoded = Array.from(kind, (character) =>
    (character.codePointAt(0) ?? 0).toString(16),
  ).join('-');
  return 'engine-status-card-engine-' + (encoded || 'empty');
}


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
      else if (item.rawResult) item.resolve(message.result ?? {});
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


function sendCommand(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Timed out waiting for packaged CDP command: ' + method));
    }, 5_000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function dispatchCdpCommand(method, params) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Timed out waiting for DevTools command ' + method));
    }, 5_000);
    pending.set(id, { resolve, reject, timer, rawResult: true });
    ws.send(JSON.stringify({ id, method, params }));
  });
}


function dispatchKey(key, code, keyCode) {
  const send = (type) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Timed out dispatching keyboard ' + type + ' for ' + key));
    }, 5_000);
    pending.set(id, { resolve: () => resolve(), reject, timer });
    ws.send(JSON.stringify({
      id,
      method: 'Input.dispatchKeyEvent',
      params: {
        type, key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode,
        ...(key === 'Tab' ? { unmodifiedText: String.fromCharCode(9), text: String.fromCharCode(9) } : {}),
      },
    }));
  });
  return send('keyDown').then(() => send('keyUp'));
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
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
  if (platform === 'win32') {
    // Electron owns renderer/GPU/crash-handler children which can keep the
    // isolated profile open after the main process exits. Terminate the
    // complete process tree before removing the profile directory.
    try {
      execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
        stdio: 'ignore',
        timeout: 10_000,
        windowsHide: true,
      });
    } catch {
      try { proc.kill(signal); } catch { /* process tree may already be gone */ }
    }
    return;
  }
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
    env: packagedChildEnv,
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

  const browserStatusApi = await evaluate('typeof window.openBot?.getBrowserEgressStatus === "function"');
  assert.equal(browserStatusApi, true, 'packaged preload must expose the read-only Browser egress status method');
  const browserStatus = await evaluate('window.openBot.getBrowserEgressStatus()');
  assert.equal(browserStatus?.available, false, 'Browser stays disabled until native process-tree egress containment is verified');
  assert.equal(typeof browserStatus?.reason, 'string', 'main-process Browser posture must include a reason');
  assert.ok(
    browserStatus.reason.includes('TCP/UDP egress boundary is installed'),
    'packaged main IPC must return the current fail-closed reason',
  );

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

  const browserCardDeadline = Date.now() + 20_000;
  let browserCard = null;
  while (Date.now() < browserCardDeadline) {
    browserCard = await evaluate(`(() => {
      const section = document.querySelector('[data-testid="browser-egress-section"]');
      const status = section?.querySelector('[data-testid="browser-egress-disabled"]');
      if (!section || !status) return null;
      const bounds = section.getBoundingClientRect();
      return {
        title: section.querySelector('h3')?.textContent?.trim() ?? '',
        status: status.textContent?.trim() ?? '',
        role: status.getAttribute('role'),
        visible: bounds.width > 0 && bounds.height > 0 && getComputedStyle(section).visibility !== 'hidden',
        controls: section.querySelectorAll('button').length,
      };
    })()`);
    if (browserCard?.status) break;
    await sleep(200);
  }
  assert.ok(browserCard, 'Settings → Security must render the Browser egress status card');
  assert.ok(browserCard.title.length > 0, 'Browser security card title must be localized and visible');
  assert.ok(browserCard.status.length > 0, 'Browser disabled posture must be rendered');
  assert.equal(browserCard.role, 'status', 'disabled posture must use an accessible status role');
  assert.equal(browserCard.visible, true, 'Browser security status card must be visible');
  assert.equal(browserCard.controls, 0, 'read-only Browser security card must not expose enable/retry controls on the healthy status path');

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


  // Verify the real Memory workspace at a narrow viewport. The packaged
  // security checks above remain in this same process/session.
  const memoryNavOpened = await evaluate(`(() => {
    const menu = document.querySelector('[data-testid="sidebar-nav-menu"]');
    if (!menu) throw new Error('Packaged sidebar navigation menu is missing');
    menu.click();
    return true;
  })()`);
  assert.equal(memoryNavOpened, true, 'packaged navigation menu must open for Memory');

  const memoryNavDeadline = Date.now() + 5_000;
  let memoryNavReady = false;
  while (Date.now() < memoryNavDeadline) {
    memoryNavReady = await evaluate(`Boolean(
      document.querySelector('[data-testid="sidebar-nav-dropdown"] [data-nav-key="memory"]')
    )`);
    if (memoryNavReady) break;
    await sleep(100);
  }
  assert.equal(memoryNavReady, true, 'packaged navigation menu must expose Memory');
  await evaluate(`(() => {
    const item = document.querySelector('[data-testid="sidebar-nav-dropdown"] [data-nav-key="memory"]');
    item.click();
    return true;
  })()`);

  const memoryDeadline = Date.now() + 20_000;
  let memoryReady = false;
  while (Date.now() < memoryDeadline) {
    memoryReady = await evaluate(`Boolean(document.querySelector('.memory-workspace [role="tablist"]'))`);
    if (memoryReady) break;
    await sleep(200);
  }
  assert.equal(memoryReady, true, 'packaged Memory route must render its tab workspace');

  let memoryMetricsApplied = false;
  try {
    await sendCommand('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
      screenWidth: 390,
      screenHeight: 844,
    });
    memoryMetricsApplied = true;

    const sidebarCollapsed = await evaluate(`(() => {
      const sidebar = document.querySelector('[data-testid="sidebar"]');
      const toggle = document.querySelector('[data-testid="sidebar-collapse-toggle"]');
      if (!sidebar || !toggle) return false;
      if (!sidebar.classList.contains('collapsed')) toggle.click();
      return true;
    })()`);
    assert.equal(sidebarCollapsed, true, 'Memory mobile viewport must expose the sidebar collapse control');

    const memorySurface = await evaluate(`(() => {
      const workspace = document.querySelector('.memory-workspace');
      const tablist = workspace?.querySelector('[role="tablist"]');
      const tabs = Array.from(tablist?.querySelectorAll('[role="tab"]') ?? []);
      const selected = tabs.filter((item) => item.getAttribute('aria-selected') === 'true');
      const panel = workspace?.querySelector('[role="tabpanel"]');
      return {
        tabCount: tabs.length,
        selectedCount: selected.length,
        selectedId: selected[0]?.id ?? '',
        panelLabelledBy: panel?.getAttribute('aria-labelledby') ?? '',
        firstTabId: tabs[0]?.id ?? '',
        lastTabId: tabs[tabs.length - 1]?.id ?? '',
        width: window.innerWidth,
        tabOverflowX: tablist ? getComputedStyle(tablist).overflowX : '',
        documentWidth: document.documentElement.scrollWidth,
        sidebarCollapsed: document.querySelector('[data-testid="sidebar"]')?.classList.contains('collapsed') === true,
      };
    })()`);
    assert.ok(memorySurface, 'Memory workspace must expose its mobile navigation surface');
    assert.equal(memorySurface.tabCount, 14, 'Memory workspace must render all 14 tab destinations');
    assert.equal(memorySurface.selectedCount, 1, 'Memory workspace must expose exactly one selected tab');
    assert.equal(memorySurface.panelLabelledBy, memorySurface.selectedId, 'Memory panel must be labelled by its selected tab');
    assert.equal(memorySurface.width, 390, 'CDP viewport must be 390px wide');
    assert.equal(memorySurface.documentWidth <= 391, true, 'Memory mobile route must not overflow horizontally');
    assert.equal(memorySurface.tabOverflowX, 'auto', 'Memory tabs must remain horizontally scrollable on mobile');
    assert.equal(memorySurface.sidebarCollapsed, true, 'Memory route must use the collapsed mobile sidebar');

    const memoryTabIds = [
      'memory-tab-memories',
      'memory-tab-blocks',
      'memory-tab-blocks-editor',
      'memory-tab-v2',
      'memory-tab-graph',
      'memory-tab-verbatim',
      'memory-tab-notes',
      'memory-tab-v3',
      'memory-tab-v5',
      'memory-tab-timeline',
      'memory-tab-letta',
      'memory-tab-v10',
      'memory-tab-v11',
      'memory-tab-v11-panel',
    ];
    assert.equal(memoryTabIds.length, memorySurface.tabCount, 'keyboard smoke tab order must match all rendered destinations');
    const focusStart = await evaluate(`(() => {
      const first = document.getElementById('memory-tab-memories');
      first?.focus();
      return { focusedFirst: Boolean(first && document.activeElement?.id === first.id) };
    })()`);
    assert.equal(focusStart.focusedFirst, true, 'Memory first tab must be keyboard focusable');

    const memoryKeyCodes = { ArrowRight: 39, ArrowLeft: 37, Home: 36, End: 35 };
    const assertMemoryTabMove = async (key, expectedIndex, description) => {
      const code = memoryKeyCodes[key];
      assert.ok(code, `unsupported Memory keyboard test key: ${key}`);
      await sendCommand('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key,
        code: key,
        windowsVirtualKeyCode: code,
        nativeVirtualKeyCode: code,
      });
      await sendCommand('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key,
        code: key,
        windowsVirtualKeyCode: code,
        nativeVirtualKeyCode: code,
      });
      await sleep(100);
      const state = await evaluate(`(() => {
        const tabs = Array.from(document.querySelectorAll('.memory-workspace [role="tab"]'));
        return {
          focusedId: document.activeElement?.id ?? '',
          selectedIds: tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true').map((tab) => tab.id),
          tabCount: tabs.length,
        };
      })()`);
      const expectedId = memoryTabIds[expectedIndex];
      assert.equal(state.tabCount, memoryTabIds.length, `${description}: all Memory tabs must remain rendered`);
      assert.equal(state.focusedId, expectedId, `${description}: keyboard focus must move to the expected tab`);
      assert.deepEqual(state.selectedIds, [expectedId], `${description}: focused and selected tabs must stay synchronized`);
    };

    // Exercise both directions, Home/End, and wrapping in the real packaged
    // renderer instead of relying only on source-pattern assertions.
    await assertMemoryTabMove('ArrowRight', 1, 'ArrowRight');
    await assertMemoryTabMove('ArrowLeft', 0, 'ArrowLeft');
    await assertMemoryTabMove('End', 13, 'End');
    await assertMemoryTabMove('ArrowRight', 0, 'ArrowRight wrap-around');
    await assertMemoryTabMove('ArrowLeft', 13, 'ArrowLeft wrap-around');
    await assertMemoryTabMove('Home', 0, 'Home');
  } finally {
    if (memoryMetricsApplied) {
      await sendCommand('Emulation.clearDeviceMetricsOverride', {}).catch(() => {});
    }
  }

  // Memory keyboard checks navigate away from Settings. Reopen the real Settings
  // route before asserting its Bot & Model tab or exercising engine controls.
  const settingsMenuOpened = await evaluate(`(() => {
    const menu = document.querySelector('[data-testid="sidebar-nav-menu"]');
    if (!menu) throw new Error('Packaged sidebar navigation menu is missing after Memory checks');
    menu.click();
    return true;
  })()`);
  assert.equal(settingsMenuOpened, true, 'packaged sidebar menu must reopen after Memory checks');

  const settingsReturnNavDeadline = Date.now() + 5_000;
  let settingsReturnNavReady = false;
  while (Date.now() < settingsReturnNavDeadline) {
    settingsReturnNavReady = await evaluate(`Boolean(
      document.querySelector('[data-testid="sidebar-nav-dropdown"] [data-nav-key="settings"]')
    )`);
    if (settingsReturnNavReady) break;
    await sleep(100);
  }
  assert.equal(settingsReturnNavReady, true, 'packaged navigation menu must expose Settings after Memory checks');
  const settingsNavSelected = await evaluate(`(() => {
    const item = document.querySelector('[data-testid="sidebar-nav-dropdown"] [data-nav-key="settings"]');
    if (!item) throw new Error('Settings navigation item is missing');
    item.click();
    return true;
  })()`);
  assert.equal(settingsNavSelected, true, 'packaged Settings navigation click must execute in the renderer');

  const settingsTabBarReady = async () => evaluate(`Boolean(
    document.querySelector('[data-testid="settings-search"]') &&
    document.querySelector('[data-tab="bot-model"]')
  )`);
  const waitForSettingsTabBar = async (timeoutMs) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await settingsTabBarReady()) return true;
      await sleep(200);
    }
    return false;
  };

  let settingsReturnReady = await waitForSettingsTabBar(20_000);
  if (!settingsReturnReady) {
    // Settings has a user-facing retry state when its top-level settings IPC
    // rejects. Exercise that recovery path rather than accepting a stuck loader.
    const retryVisible = await evaluate(`Boolean(document.querySelector('[data-testid="settings-retry"]'))`);
    if (retryVisible) {
      const retryClicked = await evaluate(`(() => {
        const button = document.querySelector('[data-testid="settings-retry"]');
        if (!button || button.disabled) return false;
        button.click();
        return true;
      })()`);
      assert.equal(retryClicked, true, 'packaged Settings retry must be enabled after a failed load');
      settingsReturnReady = await waitForSettingsTabBar(20_000);
    }
  }
  if (!settingsReturnReady) {
    const settingsDiagnostics = await evaluate(`(() => ({
      href: location.href,
      body: document.body?.innerText?.slice(-2000) ?? '',
      retryVisible: Boolean(document.querySelector('[data-testid="settings-retry"]')),
      searchVisible: Boolean(document.querySelector('[data-testid="settings-search"]')),
      tabIds: [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.id).slice(0, 12),
      navigationOpen: Boolean(document.querySelector('[data-testid="sidebar-nav-dropdown"]')),
      sidebarMenuExpanded: document.querySelector('[data-testid="sidebar-nav-menu"]')?.getAttribute('aria-expanded') ?? null,
      settingsHeading: [...document.querySelectorAll('h1,h2,h3')].map((node) => node.textContent?.trim()).filter(Boolean).slice(-12),
    }))()`);
    assert.equal(
      settingsReturnReady,
      true,
      'packaged Settings must return to its Bot & Model tab bar; retry was attempted when available; diagnostics=' + JSON.stringify(settingsDiagnostics),
    );
  }

  // Settings → Bot & Model → Engines: prove the production inventory is mounted
  // inside the packaged Electron app, not only covered by source assertions.
  const engineTabDeadline = Date.now() + 5_000;
  let engineTabReady = false;
  while (Date.now() < engineTabDeadline) {
    engineTabReady = await evaluate(`Boolean(
      document.querySelector('[data-tab="bot-model"]') &&
      document.querySelector('[data-testid="settings-search"]')
    )`);
    if (engineTabReady) break;
    await sleep(100);
  }
  assert.equal(engineTabReady, true, 'packaged Settings must expose the Bot & Model tab');
  await evaluate(`(() => {
    const tab = document.querySelector('[data-tab="bot-model"]');
    if (!tab) throw new Error('Bot & Model Settings tab is missing');
    tab.click();
    return true;
  })()`);


  // Prove that the packaged main process can detect a real executable on
  // its inherited PATH and that env-based Aider readiness never exposes the
  // API-key value. The two aliases above are copies/symlinks of Node itself;
  // the only invocation they receive is --version.
  const packagedWindsurfCardId = engineStatusCardTestId('windsurf');
  const packagedAiderCardId = engineStatusCardTestId('aider');
  const builtInEngineProbeDeadline = Date.now() + 25_000;
  let builtInEngineProbeState = null;
  while (Date.now() < builtInEngineProbeDeadline) {
    builtInEngineProbeState = await evaluate(`(() => {
      const readCard = (testId) => {
        const card = document.querySelector('[data-testid="' + testId + '"]');
        const badge = card?.querySelector('.engine-status-badge');
        const details = card?.querySelector('.engine-status-card__details');
        const toggle = card?.querySelector('input[type="checkbox"][aria-labelledby]');
        return {
          found: Boolean(card),
          badgeClass: badge?.className ?? '',
          badgeText: badge?.textContent?.trim() ?? '',
          details: details?.textContent ?? '',
          enabled: toggle?.checked ?? null,
        };
      };
      return {
        windsurf: readCard(${JSON.stringify(packagedWindsurfCardId)}),
        aider: readCard(${JSON.stringify(packagedAiderCardId)}),
        secretInRenderer: document.body.innerText.includes(${JSON.stringify(packagedEngineProbeSecret)}),
      };
    })()`);
    if (
      builtInEngineProbeState?.windsurf?.details.includes(packagedCliProbeDirectory) &&
      builtInEngineProbeState?.aider?.details.includes(packagedCliProbeDirectory)
    ) break;
    await sleep(200);
  }
  assert.ok(
    builtInEngineProbeState?.windsurf?.found,
    'packaged detector must discover the isolated Devin CLI alias on PATH',
  );
  assert.ok(
    builtInEngineProbeState.windsurf.details.includes(packagedDevinProbePath),
    'Windsurf/Devin card must report the exact PATH-resolved executable',
  );
  assert.ok(
    builtInEngineProbeState.windsurf.details.includes(process.version.slice(1)),
    'packaged detector must probe and render the executable version',
  );
  assert.ok(
    builtInEngineProbeState.windsurf.badgeClass.includes('approval'),
    'Windsurf/Devin with no auth probe must remain unknown, not falsely signed in',
  );
  assert.equal(
    builtInEngineProbeState.windsurf.enabled,
    false,
    'host CLI detection must not enable a provider without explicit user opt-in',
  );
  assert.ok(
    builtInEngineProbeState.aider?.found,
    'packaged detector must discover the isolated Aider CLI alias on PATH',
  );
  assert.ok(
    builtInEngineProbeState.aider.details.includes(packagedAiderProbePath),
    'Aider card must report the exact PATH-resolved executable',
  );
  assert.ok(
    builtInEngineProbeState.aider.badgeClass.includes('done'),
    'Aider should report key presence as available without starting the provider',
  );
  assert.ok(
    builtInEngineProbeState.aider.details.includes('OpenAI API key'),
    'Aider card may display the provider-key label, never the key value',
  );
  assert.equal(
    builtInEngineProbeState.aider.enabled,
    false,
    'Aider must remain opt-out despite its detected availability',
  );
  assert.equal(
    builtInEngineProbeState.secretInRenderer,
    false,
    'environment API-key value must never be rendered in packaged Settings',
  );
  console.log('Packaged built-in Engine detection passed: PATH/version probe, unknown auth fail-closed, env-key label-only redaction, and default opt-out.');

  // Exercise the real packaged custom-CLI path through the form, preload and
  // main-process registry. The runner's Node executable is only version-probed
  // with --version; this smoke never starts an ACP session or a provider.
  // The app uses the isolated --user-data-dir above, deleted in finally.
  const packagedCustomBinaryPath = process.execPath;
  const customCliFormSubmitted = await evaluate(`(() => {
    const values = [
      ['custom-cli-id', ${JSON.stringify(packagedCustomCliId)}],
      ['custom-cli-label', 'Packaged smoke ACP'],
      ['custom-cli-binary', ${JSON.stringify(packagedCustomBinaryPath)}],
      ['custom-cli-args', 'acp'],
      ['custom-cli-status-args', ''],
    ];
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (!setter) throw new Error('Native input value setter is unavailable');
    for (const [id, value] of values) {
      const input = document.getElementById(id);
      if (!(input instanceof HTMLInputElement)) throw new Error('Custom CLI input is missing: ' + id);
      setter.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const statusInput = document.getElementById('custom-cli-status-args');
    const submit = statusInput?.closest('.field')?.nextElementSibling?.querySelector('button');
    if (!(submit instanceof HTMLButtonElement)) throw new Error('Custom CLI Add button is missing');
    submit.click();
    return true;
  })()`);
  assert.equal(customCliFormSubmitted, true, 'packaged Custom CLI form must submit');

  const customCliCardState = async () => evaluate(`(() => {
    const card = Array.from(document.querySelectorAll('.engine-status-card')).find((candidate) =>
      candidate.querySelector('.engine-status-card__title')?.textContent?.trim() === 'Packaged smoke ACP'
    );
    if (!card) return null;
    const toggle = card.querySelector('input[type="checkbox"][aria-labelledby]');
    const title = card.querySelector('.engine-status-card__title');
    const ariaLabelledBy = toggle?.getAttribute('aria-labelledby') ?? '';
    const labelIds = ariaLabelledBy.trim().split(' ').filter(Boolean);
    const resolvedLabels = labelIds.map((id) => ({
      id,
      text: document.getElementById(id)?.textContent?.trim() ?? null,
    }));
    return {
      status: card.querySelector('[role="status"]')?.textContent?.trim() ?? '',
      checked: toggle?.checked ?? null,
      disabled: toggle?.disabled ?? true,
      titleText: title?.textContent?.trim() ?? '',
      titleId: title?.id ?? '',
      ariaLabelledBy,
      labelIds,
      resolvedLabels,
      accessibleName: resolvedLabels.map((label) => label.text ?? '').join(' '),
      actionCount: card.querySelectorAll('.engine-status-card__actions button').length,
    };
  })()`);
  const customCliDeadline = Date.now() + 25_000;
  let customCliState = null;
  while (Date.now() < customCliDeadline) {
    customCliState = await customCliCardState();
    if (customCliState?.status && customCliState.actionCount === 3) break;
    await sleep(200);
  }
  assert.ok(customCliState, 'real main IPC must add the custom CLI card to packaged Settings');
  assert.ok(customCliState.status.length > 0, 'custom CLI card must expose a status role');
  assert.equal(customCliState.checked, true, 'new custom CLI starts opt-in after an explicit Add action');
  assert.ok(customCliState.accessibleName.includes('Packaged smoke ACP'),
    'custom CLI opt-in checkbox must have an accessible name containing its engine label: ' + JSON.stringify(customCliState));
  assert.equal(customCliState.actionCount, 3, 'custom CLI card must expose Redetect, Edit and Remove actions');

  // Toggle off and on through the visible React checkbox, exercising the
  // actual engines:set-enabled main-process handler and renderer reconciliation.
  await evaluate(`(() => {
    const card = Array.from(document.querySelectorAll('.engine-status-card')).find((candidate) =>
      candidate.querySelector('.engine-status-card__title')?.textContent?.trim() === 'Packaged smoke ACP'
    );
    const toggle = card?.querySelector('input[type="checkbox"][aria-labelledby]');
    if (!toggle || !toggle.checked || toggle.disabled) throw new Error('Custom CLI checkbox is not ready to disable');
    toggle.click();
    return true;
  })()`);
  const toggleOffDeadline = Date.now() + 8_000;
  let customCliToggledOff = false;
  while (Date.now() < toggleOffDeadline) {
    const state = await customCliCardState();
    if (state && state.checked === false && state.disabled === false) {
      customCliToggledOff = true;
      break;
    }
    await sleep(100);
  }
  assert.equal(customCliToggledOff, true, 'packaged checkbox must persist the opt-out through main IPC');
  await evaluate(`(() => {
    const card = Array.from(document.querySelectorAll('.engine-status-card')).find((candidate) =>
      candidate.querySelector('.engine-status-card__title')?.textContent?.trim() === 'Packaged smoke ACP'
    );
    const toggle = card?.querySelector('input[type="checkbox"][aria-labelledby]');
    if (!toggle || toggle.checked || toggle.disabled) throw new Error('Custom CLI checkbox is not ready to re-enable');
    toggle.click();
    return true;
  })()`);
  const toggleOnDeadline = Date.now() + 8_000;
  let customCliToggledOn = false;
  while (Date.now() < toggleOnDeadline) {
    const state = await customCliCardState();
    if (state && state.checked === true && state.disabled === false) {
      customCliToggledOn = true;
      break;
    }
    await sleep(100);
  }
  assert.equal(customCliToggledOn, true, 'packaged checkbox must persist the opt-in through main IPC');

  // Re-detect through the exposed preload API and assert the actual main-process
  // snapshot. The same Redetect action is present on the card above.
  const customCliRedetectResult = await evaluate(`window.openBot.redetectEngine({
    kind: 'custom-acp:packaged-smoke',
  }).then((snapshot) => {
    const engine = snapshot?.engines?.['custom-acp:packaged-smoke'];
    return { exists: Boolean(engine), status: engine?.status ?? null, enabled: engine?.enabled ?? null };
  })`);
  assert.equal(customCliRedetectResult?.exists, true, 'preload redetect must return the custom engine in its new snapshot');
  assert.equal(customCliRedetectResult.status, 'unknown', 'omitting statusArgs must never claim the custom CLI is signed in');
  assert.equal(customCliRedetectResult.enabled, true, 'redetect must preserve the explicit opt-in state');

  // Remove through the visible card action and the real confirmation dialog.
  await evaluate(`(() => {
    const card = Array.from(document.querySelectorAll('.engine-status-card')).find((candidate) =>
      candidate.querySelector('.engine-status-card__title')?.textContent?.trim() === 'Packaged smoke ACP'
    );
    const buttons = card?.querySelectorAll('.engine-status-card__actions button');
    const remove = buttons?.item(buttons.length - 1);
    if (!(remove instanceof HTMLButtonElement) || remove.disabled) throw new Error('Custom CLI Remove button is not ready');
    remove.click();
    return true;
  })()`);
  const confirmDeadline = Date.now() + 5_000;
  let confirmReady = false;
  while (Date.now() < confirmDeadline) {
    confirmReady = await evaluate(`Boolean(document.querySelector('[data-testid="confirm-modal-confirm"]'))`);
    if (confirmReady) break;
    await sleep(100);
  }
  assert.equal(confirmReady, true, 'custom CLI removal must require the in-app confirmation modal');
  await evaluate(`(() => {
    const confirm = document.querySelector('[data-testid="confirm-modal-confirm"]');
    if (!(confirm instanceof HTMLButtonElement)) throw new Error('Custom CLI confirmation button is missing');
    confirm.click();
    return true;
  })()`);
  const removeDeadline = Date.now() + 20_000;
  let customCliRemoved = false;
  while (Date.now() < removeDeadline) {
    const stillPresent = await evaluate(`Array.from(document.querySelectorAll('.engine-status-card')).some((candidate) =>
      candidate.querySelector('.engine-status-card__title')?.textContent?.trim() === 'Packaged smoke ACP'
    )`);
    if (!stillPresent) {
      customCliRemoved = true;
      break;
    }
    await sleep(150);
  }
  assert.equal(customCliRemoved, true, 'confirmed removal must delete the custom engine card from the packaged inventory');
  console.log('Packaged custom Engine IPC acceptance passed: Add → unknown (no status command) → opt-out → opt-in → redetect → confirmed Remove. The Node runtime is only version-probed; no ACP session or provider is started.');

  const enginesDeadline = Date.now() + 20_000;
  let engineSurface = null;
  while (Date.now() < enginesDeadline) {
    engineSurface = await evaluate(`(() => {
      const section = document.querySelector('[data-section="engines"]');
      if (!section) return null;
      const bounds = section.getBoundingClientRect();
      const list = section.querySelector('[data-testid="engine-status-list"]');
      const cards = list ? Array.from(list.querySelectorAll('.engine-status-card')) : [];
      const loading = Boolean(section.querySelector('[data-testid="engines-loading"]'));
      let accessibleCards = 0;
      const inaccessibleSamples = [];
      const cardDiagnostics = [];
      for (const card of cards) {
        const title = card.querySelector('.engine-status-card__title');
        const status = card.querySelector('.engine-status-badge[role="status"]');
        const toggle = card.querySelector('input[type="checkbox"][aria-labelledby]');
        const labelIds = (toggle?.getAttribute('aria-labelledby') ?? '').trim().split(' ').filter(Boolean);
        const labels = labelIds.map((id) => document.getElementById(id)?.textContent?.trim() ?? '');
        const accessibleName = labels.join(' ').trim();
        cardDiagnostics.push({
          accessibleName,
          statusText: status?.textContent?.trim() ?? '',
          ariaLabelledBy: toggle?.getAttribute('aria-labelledby') ?? '',
        });
        const accessible = Boolean(
          title?.textContent?.trim() &&
          status?.textContent?.trim() &&
          toggle &&
          labelIds.length === 2 &&
          labels.length === 2 &&
          labels.every(Boolean)
        );
        if (accessible) accessibleCards += 1;
        else if (inaccessibleSamples.length < 10) {
          inaccessibleSamples.push({
            title: title?.textContent?.trim() ?? 'unnamed engine',
            hasStatus: Boolean(status),
            statusText: status?.textContent?.trim() ?? '',
            hasToggle: Boolean(toggle),
            ariaLabelledBy: toggle?.getAttribute('aria-labelledby') ?? '',
            labelIds,
            labels,
          });
        }
      }
      return {
        title: section.querySelector('h3')?.textContent?.trim() ?? '',
        visible: bounds.width > 0 && bounds.height > 0 &&
          getComputedStyle(section).visibility !== 'hidden',
        cards: cards.length,
        loading,
        accessibleCards,
        inaccessibleSamples,
        cardDiagnostics,
        statusAnnouncement: (() => {
          const region = section.querySelector(
            '.engine-status-announcement[role="status"][aria-live="polite"][aria-atomic="true"]',
          );
          return region ? {
            present: true,
            live: region.getAttribute('aria-live'),
            atomic: region.getAttribute('aria-atomic'),
          } : { present: false, live: null, atomic: null };
        })(),
      };
    })()`);
    if (engineSurface?.visible && engineSurface.cards > 0 && !engineSurface.loading) break;
    await sleep(200);
  }
  assert.ok(engineSurface, 'packaged Settings → Engines section must render');
  assert.ok(engineSurface.title.length > 0, 'Engines section title must be localized');
  assert.equal(engineSurface.visible, true, 'Engines section must be visible');
  assert.ok(engineSurface.cards > 0, 'built-in detector snapshots must render engine cards');
  assert.equal(
    engineSurface.loading,
    false,
    'packaged Engine screenshots must wait until the initial inventory load has settled',
  );
  assert.equal(
    engineSurface.statusAnnouncement.present,
    true,
    'packaged Engines view must expose the single aggregate status announcement region',
  );
  assert.equal(engineSurface.statusAnnouncement.live, 'polite');
  assert.equal(engineSurface.statusAnnouncement.atomic, 'true');
  assert.equal(
    engineSurface.accessibleCards,
    engineSurface.cards,
    'every packaged engine card must expose a status and a correctly associated accessible toggle: ' +
      JSON.stringify(engineSurface.inaccessibleSamples),
  );

  // Inspect Chromium's computed accessibility tree, not only DOM attributes:
  // every visible Engine checkbox must be exposed as a named checkbox and
  // each per-card status badge must remain exposed with the status role.
  await dispatchCdpCommand('Accessibility.enable', {});
  const engineAccessibilityTree = await dispatchCdpCommand('Accessibility.getFullAXTree', {});
  const engineAxNodes = Array.isArray(engineAccessibilityTree?.nodes)
    ? engineAccessibilityTree.nodes
    : [];
  assert.ok(engineAxNodes.length > 0, 'packaged renderer must expose a Chromium accessibility tree');
  const normalizeAxName = (value) =>
    typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  const engineAxCheckboxNames = engineAxNodes
    .filter((node) => !node.ignored && node.role?.value === 'checkbox')
    .map((node) => normalizeAxName(node.name?.value))
    .filter(Boolean);
  const engineAxStatusCount = engineAxNodes.filter(
    (node) => !node.ignored && node.role?.value === 'status',
  ).length;
  assert.equal(engineSurface.cardDiagnostics.length, engineSurface.cards,
    'each packaged Engine card must produce a computed-name record for AX-tree comparison');
  const missingAxCheckboxes = engineSurface.cardDiagnostics.filter((card) => {
    const expectedName = normalizeAxName(card.accessibleName);
    return !expectedName || !engineAxCheckboxNames.includes(expectedName);
  });
  assert.equal(
    missingAxCheckboxes.length,
    0,
    'every Engine checkbox must expose its computed aria-labelledby name in Chromium AX tree: ' +
      JSON.stringify(missingAxCheckboxes.map((card) => ({
        name: card.accessibleName,
        status: card.statusText,
        ariaLabelledBy: card.ariaLabelledBy,
      }))),
  );
  assert.ok(
    engineAxStatusCount >= engineSurface.cards,
    'every Engine status badge must remain exposed as a status role in Chromium AX tree; found ' +
      engineAxStatusCount + ' for ' + engineSurface.cards + ' cards',
  );
  const engineAccessibilityEvidence = {
    checkboxCount: engineSurface.cards,
    namedCheckboxCount: engineSurface.cardDiagnostics.length - missingAxCheckboxes.length,
    statusRoleCount: engineAxStatusCount,
  };

  // Measure actual computed text/background colors in the packaged renderer.
  // Change only the in-memory root theme attribute; restore it before returning.
  const engineReasonContrastExpression = [
    '(async () => {',
    '  const root = document.documentElement;',
    "  const originalTheme = root.getAttribute('data-theme');",
    '  const channels = (value) => {',
    '    const parsed = value.match(/[0-9.]+/g)?.map(Number);',
    "    if (!parsed || parsed.length < 3) throw new Error('Unexpected computed color: ' + value);",
    '    return parsed.slice(0, 3);',
    '  };',
    '  const luminance = (value) => {',
    '    const rgb = channels(value).map((channel) => channel / 255);',
    '    const linear = rgb.map((channel) => channel <= 0.04045',
    '      ? channel / 12.92',
    '      : ((channel + 0.055) / 1.055) ** 2.4);',
    '    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];',
    '  };',
    '  const contrast = (foreground, background) => {',
    '    const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);',
    '    return (values[0] + 0.05) / (values[1] + 0.05);',
    '  };',
    '  const results = {};',
    '  try {',
    "    for (const theme of ['light', 'dark', 'paper']) {",
    "      root.setAttribute('data-theme', theme);",
    '      // Wait for two rendered frames so platform Chromium has applied root theme tokens to descendants before reading computed styles.',
    '      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));',
    "      const reasons = Array.from(document.querySelectorAll('[data-section=\"engines\"] .engine-status-card__reason'));",
    "      const muted = Array.from(document.querySelectorAll('[data-section=\"engines\"] .engine-status-card__kind, [data-section=\"engines\"] .engine-status-card__details p:not(.engine-status-card__reason):not(.engine-status-card__opt-in), [data-section=\"engines\"] .hint'));",
    "      if (reasons.length === 0) throw new Error('No unavailable engine reason text was rendered');",
    "      if (muted.length === 0) throw new Error('No Engine muted metadata text was rendered');",
    "      const ratios = reasons.map((reason) => {",
    "        const card = reason.closest('.engine-status-card');",
    "        if (!card) throw new Error('Engine reason is detached from its status card');",
    "        const style = getComputedStyle(reason);",
    "        const cardStyle = getComputedStyle(card);",
    '        // Force a descendant layout flush after root data-theme changes; Windows Chromium can otherwise return a stale computed color while the custom property has already updated.',
    "        void reason.offsetWidth;",
    '        const matchedRules = [];',
    '        const visitRules = (rules, source) => {',
    '          for (const rule of Array.from(rules)) {',
    '            if (rule.cssRules) { visitRules(rule.cssRules, source); continue; }',
    '            if (!rule.selectorText || !rule.style) continue;',
    '            try { if (reason.matches(rule.selectorText)) matchedRules.push({ selector: rule.selectorText, color: rule.style.color || null, source }); } catch {}',
    '          }',
    '        };',
    '        for (const sheet of Array.from(document.styleSheets)) { try { visitRules(sheet.cssRules, sheet.href || "inline"); } catch {} }',
    '        const ancestors = [];',
    '        for (let node = reason; node && ancestors.length < 6; node = node.parentElement) { const nodeStyle = getComputedStyle(node); ancestors.push({ tag: node.tagName, className: typeof node.className === "string" ? node.className : "", color: nodeStyle.color, warnToken: nodeStyle.getPropertyValue("--warn-text").trim(), inlineStyle: node.getAttribute?.("style") ?? null }); }',
    '        return { ratio: contrast(style.color, cardStyle.backgroundColor), foreground: style.color, background: cardStyle.backgroundColor, warnToken: getComputedStyle(root).getPropertyValue("--warn-text").trim(), reasonWarnToken: getComputedStyle(reason).getPropertyValue("--warn-text").trim(), cardWarnToken: getComputedStyle(card).getPropertyValue("--warn-text").trim(), reasonClass: reason.className, reasonInlineStyle: reason.getAttribute("style"), matchedRules, ancestors };',
    "      });",
    "      const mutedRatios = muted.map((element) => {",
    "        const surface = element.closest('.engine-status-card') ?? element.closest('[data-section=\"engines\"]');",
    "        if (!surface) throw new Error('Engine muted text is detached from its surface');",
    "        return contrast(getComputedStyle(element).color, getComputedStyle(surface).backgroundColor);",
    "      });",
    "      results[theme] = { count: ratios.length, minimum: Math.min(...ratios.map((item) => item.ratio)), sample: ratios[0], mutedCount: mutedRatios.length, mutedMinimum: Math.min(...mutedRatios) };",
    '    }',
    '    return results;',
    '  } finally {',
    "    if (originalTheme === null) root.removeAttribute('data-theme');",
    "    else root.setAttribute('data-theme', originalTheme);",
    '  }',
    '})()',
  ].join('\n');
  const engineReasonContrast = await evaluate(engineReasonContrastExpression);
  for (const theme of ['light', 'dark', 'paper']) {
    assert.ok(engineReasonContrast?.[theme]?.count > 0, 'packaged ' + theme + ' theme must render engine reason text');
    assert.ok(
      engineReasonContrast[theme].minimum >= 4.5,
      'packaged ' + theme + ' theme reason contrast must be >= 4.5:1; got ' +
        engineReasonContrast[theme].minimum.toFixed(2) + ':1; computed sample=' + JSON.stringify(engineReasonContrast[theme].sample),
    );
    assert.ok(engineReasonContrast[theme].mutedCount > 0, 'packaged ' + theme + ' theme must render Engine muted metadata');
    assert.ok(engineReasonContrast[theme].mutedMinimum >= 4.5, 'packaged ' + theme + ' Engine muted metadata contrast must be >= 4.5:1; got ' + engineReasonContrast[theme].mutedMinimum.toFixed(2) + ':1');
  }

  // Navigate with real keyboard input; do not toggle the checkbox or mutate engine settings.
  const focusPlan = await evaluate(`(() => {
    const tab = document.querySelector('[data-tab="bot-model"]');
    const first = document.querySelector('[data-section="engines"] .engine-status-card input[type="checkbox"][aria-labelledby]');
    if (!tab || !first) throw new Error('Bot & Model tab or first Engine checkbox is missing');
    const selector = 'a[href], area[href], input:not([type="hidden"]), select, textarea, button, [contenteditable="true"], [tabindex]';
    const focusables = [...document.querySelectorAll(selector)].filter((element) => {
      const style = getComputedStyle(element);
      return element.tabIndex >= 0 && !element.disabled &&
        element.getClientRects().length > 0 && style.visibility !== 'hidden' &&
        !element.closest('[inert]');
    });
    return {
      startIndex: focusables.indexOf(tab),
      targetIndex: focusables.indexOf(first),
      focusableCount: focusables.length,
      tabSteps: (focusables.indexOf(first) - focusables.indexOf(tab) + focusables.length) % focusables.length,
      checkedBefore: first.checked,
    };
  })()`);
  assert.ok(focusPlan?.startIndex >= 0, 'Bot & Model tab must be in the keyboard focus order');
  assert.ok(
    focusPlan?.targetIndex >= 0,
    'first Engine checkbox must be keyboard tabbable; focus plan: ' + JSON.stringify(focusPlan),
  );
  await evaluate(`(() => {
    const tab = document.querySelector('[data-tab="bot-model"]');
    tab.focus();
    return true;
  })()`);
  let engineToggleFocused = false;
  const focusTrace = [];
  // Native platform controls (notably <select>) can expose a different
  // sequential Tab traversal from the DOM's simplified focusable index.
  // Bound the real-keyboard probe by the complete measured focusable set,
  // rather than stopping at the DOM-index distance.
  const maxTabPresses = Math.min(Math.max(1, focusPlan.focusableCount + 2), 512);
  for (let attempt = 0; attempt < maxTabPresses; attempt++) {
    await dispatchKey('Tab', 'Tab', 9);
    const focusState = await evaluate(`(() => {
      const active = document.activeElement;
      const first = document.querySelector('[data-section="engines"] .engine-status-card input[type="checkbox"][aria-labelledby]');
      return {
        focusedTarget: Boolean(first && active === first),
        activeTag: active?.tagName ?? null,
        activeId: active?.id ?? null,
        activeType: active?.getAttribute?.('type') ?? null,
        activeText: (active?.textContent ?? '').trim().slice(0, 80),
        activeLabel: (active?.getAttribute?.('aria-label') ?? active?.getAttribute?.('aria-labelledby') ?? '').slice(0, 120),
      };
    })()`);
    focusTrace.push({ attempt: attempt + 1, ...focusState });
    engineToggleFocused = focusState?.focusedTarget === true;
    if (engineToggleFocused) break;
  }
  assert.equal(
    engineToggleFocused,
    true,
    'keyboard Tab navigation must reach the first Engine opt-in checkbox; plan: ' +
      JSON.stringify(focusPlan) + '; focus trace: ' + JSON.stringify(focusTrace.slice(-8)),
  );
  const checkedAfterFocus = await evaluate(`document.querySelector('[data-section="engines"] .engine-status-card input[type="checkbox"][aria-labelledby]')?.checked`);
  assert.equal(checkedAfterFocus, focusPlan.checkedBefore, 'keyboard navigation must not toggle the Engine setting');
  const focusRing = await evaluate(`(() => {
    const active = document.activeElement;
    const style = getComputedStyle(active);
    return {
      visible: active.matches(':focus-visible'),
      outlineStyle: style.outlineStyle,
      outlineWidth: Number.parseFloat(style.outlineWidth) || 0,
      outlineColor: style.outlineColor,
    };
  })()`);
  assert.equal(focusRing.visible, true, 'keyboard-focused engine checkbox must match :focus-visible');
  assert.ok(focusRing.outlineWidth >= 2 && focusRing.outlineStyle !== 'none', 'engine checkbox must render a visible 2px focus ring');

  await dispatchCdpCommand('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
  const forcedFocusRing = await evaluate(`(() => {
    const active = document.activeElement;
    const style = getComputedStyle(active);
    return {
      visible: active.matches(':focus-visible'),
      outlineStyle: style.outlineStyle,
      outlineWidth: Number.parseFloat(style.outlineWidth) || 0,
      outlineColor: style.outlineColor,
    };
  })()`);
  assert.equal(forcedFocusRing.visible, true, 'forced-colors must preserve the keyboard focus state');
  assert.ok(forcedFocusRing.outlineWidth >= 2 && forcedFocusRing.outlineStyle !== 'none', 'forced-colors must preserve a visible engine focus ring');
  await dispatchCdpCommand('Emulation.setEmulatedMedia', { features: [] });
  const keyboardAcceptance = {
    target: 'first Engine checkbox',
    normal: focusRing,
    forcedColors: forcedFocusRing,
  };
  console.log(`Packaged ${platform} Electron smoke passed: app.asar, renderer, Browser fail-closed egress, Security → Vault, Memory keyboard navigation, and Settings → Engines (${engineSurface.cards} cards; accessible status/toggles); AX/contrast/keyboard evidence `+JSON.stringify({engineAccessibilityEvidence,engineReasonContrast,keyboardAcceptance})+` are live.`);

  const visualEvidenceCards = engineSurface.cards;
  const visualEvidenceDir = path.join(repo, 'artifacts', 'packaged-ui');
  mkdirSync(visualEvidenceDir, { recursive: true });

  // Capture the actual Settings → Engines surface at a narrow desktop viewport
  // as well. This verifies the 390px layout in the packaged app, not only that
  // the stylesheet contains a responsive grid declaration.
  await dispatchCdpCommand('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(200);
  const narrowSidebarCollapseTriggered = await evaluate(`(() => {
    const sidebar = document.querySelector('[data-testid="sidebar"]');
    const toggle = document.querySelector('[data-testid="sidebar-collapse-toggle"]');
    if (!sidebar || !toggle) return false;
    if (!sidebar.classList.contains('collapsed')) toggle.click();
    return true;
  })()`);
  assert.equal(narrowSidebarCollapseTriggered, true,
    '390px packaged shell must expose its user-toggleable sidebar collapse control');
  // Keep event dispatch synchronous in CDP and wait on the host side;
  // Windows background-renderer RAF throttling must not hold an awaitPromise.
  await sleep(150);
  const narrowSidebarCollapsed = await evaluate(
    `document.querySelector('[data-testid="sidebar"]')?.classList.contains('collapsed') === true`,
  );
  assert.equal(narrowSidebarCollapsed, true,
    '390px packaged shell must use the user-toggleable collapsed sidebar rail');
  await sleep(100);
  const mobileLayout = await evaluate(`(() => {
    const section = document.querySelector('[data-section="engines"]');
    const list = section?.querySelector('[data-testid="engine-status-list"]');
    const sidebar = document.querySelector('[data-testid="sidebar"]');
    if (!section || !list || !sidebar) return null;
    const sidebarEmptyStates = Array.from(sidebar.querySelectorAll('.empty'));
    const sidebarEmptyStatesHidden = sidebarEmptyStates.length > 0 &&
      sidebarEmptyStates.every((node) => getComputedStyle(node).display === 'none');
    section.scrollIntoView({ block: 'start', behavior: 'instant' });
    const sectionBounds = section.getBoundingClientRect();
    const cards = Array.from(list.querySelectorAll('.engine-status-card'));
    const cardBounds = cards.map((card) => {
      const rect = card.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        clientWidth: card.clientWidth,
        scrollWidth: card.scrollWidth,
      };
    });
    const actionButtons = Array.from(section.querySelectorAll('.engine-status-card__actions button'));
    const buttonsInsideCards = cards.every((card) => {
      const cardRect = card.getBoundingClientRect();
      const buttons = Array.from(card.querySelectorAll('.engine-status-card__actions button'));
      return buttons.length > 0 && buttons.every((button) => {
        const buttonRect = button.getBoundingClientRect();
        return buttonRect.left >= cardRect.left - 1 && buttonRect.right <= cardRect.right + 1;
      });
    });
    const columns = getComputedStyle(list).gridTemplateColumns.trim().split(/\s+/).length;
    return {
      viewport: window.innerWidth,
      sidebarWidth: sidebar.clientWidth,
      sidebarScrollWidth: sidebar.scrollWidth,
      sidebarEmptyStatesHidden,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      sectionWidth: section.clientWidth,
      sectionScrollWidth: section.scrollWidth,
      sectionLeft: sectionBounds.left,
      sectionRight: sectionBounds.right,
      listWidth: list.clientWidth,
      listScrollWidth: list.scrollWidth,
      columns,
      cards: cards.length,
      actionButtonCount: actionButtons.length,
      cardsFit: cardBounds.every((item) =>
        item.left >= sectionBounds.left - 1 &&
        item.right <= sectionBounds.right + 1 &&
        item.scrollWidth <= item.clientWidth
      ),
      buttonsInsideCards,
    };
  })()`);
  assert.ok(mobileLayout, 'packaged 390px Engine section must remain mounted');
  assert.equal(mobileLayout.viewport, 390, 'narrow packaged viewport must be 390px');
  assert.ok(mobileLayout.sidebarWidth > 0 && mobileLayout.sidebarWidth <= 64 &&
    mobileLayout.sidebarScrollWidth <= mobileLayout.sidebarWidth,
    'collapsed sidebar rail must fit within 64px at 390px: ' + JSON.stringify(mobileLayout));
  assert.equal(mobileLayout.sidebarEmptyStatesHidden, true,
    'collapsed sidebar must not show clipped empty-state copy at 390px');
  assert.ok(mobileLayout.documentWidth <= 390 && mobileLayout.bodyWidth <= 390,
    'narrow packaged Engine UI must not overflow the document horizontally: ' + JSON.stringify(mobileLayout));
  assert.ok(mobileLayout.sectionWidth > 0 && mobileLayout.sectionScrollWidth <= mobileLayout.sectionWidth,
    'Engine section must not own horizontal overflow at 390px: ' + JSON.stringify(mobileLayout));
  assert.ok(mobileLayout.listWidth > 0 && mobileLayout.listScrollWidth <= mobileLayout.listWidth,
    'Engine card grid must not overflow horizontally at 390px: ' + JSON.stringify(mobileLayout));
  assert.equal(mobileLayout.columns, 1, '390px Engine inventory must render one column');
  assert.equal(mobileLayout.cards, visualEvidenceCards, 'all Engine cards must remain mounted at 390px');
  assert.ok(mobileLayout.actionButtonCount >= mobileLayout.cards, 'each Engine card must keep at least one action button at 390px');
  assert.equal(mobileLayout.cardsFit, true, 'all Engine cards and text must fit their section at 390px');
  assert.equal(mobileLayout.buttonsInsideCards, true, 'Engine actions must remain inside their cards at 390px');

  // Redact every Engine diagnostic row through the Chrome DevTools DOM
  // protocol before either screenshot is captured. Renderer layout/evaluation
  // is deliberately complete before entering this redaction/capture block.
  await dispatchCdpCommand('DOM.enable', {});
  const documentSnapshot = await dispatchCdpCommand('DOM.getDocument', { depth: -1, pierce: true });
  const diagnosticNodes = await dispatchCdpCommand('DOM.querySelectorAll', {
    nodeId: documentSnapshot.root.nodeId,
    selector: '.engine-status-card__details',
  });
  assert.equal(diagnosticNodes.nodeIds.length, engineSurface.cards,
    'every Engine card diagnostic row must be redacted before screenshot capture');
  for (const nodeId of [...diagnosticNodes.nodeIds].reverse()) {
    await dispatchCdpCommand('DOM.setOuterHTML', {
      nodeId,
      outerHTML: '<div class="engine-status-card__details"><p class="engine-status-card__kind">Diagnostics redacted</p></div>',
    });
  }
  const mobileScreenshot = await dispatchCdpCommand('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
    clip: { x: 0, y: 0, width: 390, height: 844, scale: 1 },
  });
  assert.ok(typeof mobileScreenshot.data === 'string' && mobileScreenshot.data.length > 0,
    'packaged renderer must return a 390px PNG for the Engine UI evidence artifact');
  const mobileVisualEvidencePath = path.join(visualEvidenceDir, 'engine-status-mobile-' + platform + '.png');
  writeFileSync(mobileVisualEvidencePath, Buffer.from(mobileScreenshot.data, 'base64'));
  assert.ok(statSync(mobileVisualEvidencePath).size > 0,
    'packaged narrow Engine UI screenshot artifact must not be empty');
  console.log('Sanitised packaged Engine UI 390px screenshot: ' + mobileVisualEvidencePath +
    ' (' + statSync(mobileVisualEvidencePath).size + ' bytes; ' + mobileLayout.cards +
    ' cards; one column; no horizontal overflow; diagnostics redacted).');

  // Capture the full desktop reference last. Windows may stop servicing renderer evaluations after this full-surface screenshot.
  await dispatchCdpCommand('Emulation.setDeviceMetricsOverride', {
    width: 1680,
    height: 1800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(150);
  const screenshot = await dispatchCdpCommand('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: 1680, height: 1800, scale: 1 },
  });
  assert.ok(typeof screenshot.data === 'string' && screenshot.data.length > 0,
    'packaged renderer must return a PNG for the Engine UI evidence artifact');
  const visualEvidencePath = path.join(visualEvidenceDir, 'engine-status-' + platform + '.png');
  writeFileSync(visualEvidencePath, Buffer.from(screenshot.data, 'base64'));
  assert.ok(statSync(visualEvidencePath).size > 0, 'packaged Engine UI screenshot artifact must not be empty');
  console.log('Sanitised packaged Engine UI screenshot: ' + visualEvidencePath + ' (' + statSync(visualEvidencePath).size + ' bytes; ' + visualEvidenceCards + ' cards; diagnostic rows redacted).');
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
  // Chromium may release profile handles shortly after process exit (especially on Windows).
  // Retry transient EPERM/EBUSY cleanup failures instead of failing an otherwise-green smoke.
  rmSync(userDataDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
