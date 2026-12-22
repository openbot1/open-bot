import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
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
    pending.set(id, { resolve, reject, timer, rawResult: true });
    ws.send(JSON.stringify({ id, method, params }));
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
      const root = document.querySelector('[data-testid=voice-v26-workspace]');
      const panel = document.querySelector('[data-testid="voice-status-panel-v26"]');
      const empty = document.querySelector('[data-testid=voice-v26-empty]');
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

  // Capture the packaged host-empty Voice state before creating the synthetic session.
  const voiceEvidenceDirectory = path.join(repo, 'artifacts', 'packaged-ui');
  mkdirSync(voiceEvidenceDirectory, { recursive: true });
  await sendCommand('Page.enable', {});
  const captureVoiceEvidence = async (state, viewport, width, height) => {
    let metricsApplied = false;
    try {
      await sendCommand('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 1, mobile: viewport === 'mobile',
        screenWidth: width, screenHeight: height,
      });
      metricsApplied = true;
      await sleep(180);
      const screenshot = await sendCommand('Page.captureScreenshot', {
        format: 'png', fromSurface: true, captureBeyondViewport: true,
      });
      assert.ok(typeof screenshot?.data === 'string' && screenshot.data.length > 0,
        'packaged Voice ' + state + ' ' + viewport + ' screenshot must contain PNG bytes');
      const output = path.join(voiceEvidenceDirectory, 'voice-v26-' + state + '-' + viewport + '-' + platform + '.png');
      writeFileSync(output, Buffer.from(screenshot.data, 'base64'));
      assert.ok(statSync(output).size > 0, 'packaged Voice screenshot must be non-empty: ' + path.basename(output));
    } finally {
      if (metricsApplied) await sendCommand('Emulation.clearDeviceMetricsOverride', {}).catch(() => {});
    }
  };
  await captureVoiceEvidence('empty', 'desktop', 1280, 900);
  await captureVoiceEvidence('empty', 'mobile', 390, 844);

  // Exercise a coordinator-backed synthetic session through the existing Harness run-tool path.
  // Exercise a populated Voice v26 session through the real local Harness
  // run-tool path. The renderer still receives only voiceV26List snapshots;
  // no test-only or renderer-controlled Voice session IPC is introduced.
  let smokeBotId = '';
  let createdSmokeBot = false;
  let smokeSessionMayBeOpen = false;
  const smokeRoutineIds = new Set();
  const smokeSessionId = 'packaged-voice-v26-' + platform + '-' + Date.now();

  const runVoiceTool = async (tool, args, label) => {
    const routine = await evaluate("window.openBot.createHarnessRoutine(" + JSON.stringify({
      botId: smokeBotId,
      name: 'Packaged Voice v26 ' + label,
      description: 'Ephemeral packaged smoke routine using the existing local Harness run-tool path.',
      trigger: { kind: 'manual' },
      action: { kind: 'run-tool', tool, args },
      enabled: true,
      maxAttempts: 1,
      retryBackoffMs: 0,
      maxQueuedRuns: 1,
    }) + ")");
    if (!routine?.id) throw new Error('Harness did not create Voice v26 routine: ' + label);
    smokeRoutineIds.add(routine.id);
    try {
      const queued = await evaluate("window.openBot.runHarnessRoutineNow(" + JSON.stringify(routine.id) + ")");
      if (!queued?.id) throw new Error('Harness did not enqueue Voice v26 routine: ' + label);
      const completed = await evaluate(
        "(async () => {"
        + "const routineId = " + JSON.stringify(routine.id) + ";"
        + "const runId = " + JSON.stringify(queued.id) + ";"
        + "const deadline = Date.now() + 15_000;"
        + "while (Date.now() < deadline) {"
        + "const runs = await window.openBot.listHarnessRoutineRuns(routineId);"
        + "const run = Array.isArray(runs) ? runs.find((item) => item.id === runId) : null;"
        + "if (run && ['ok', 'error', 'skipped'].includes(run.status)) return run;"
        + "await new Promise((resolve) => setTimeout(resolve, 100));"
        + "}"
        + "throw new Error('Harness Voice v26 run timed out: ' + routineId + '/' + runId);"
        + "})()"
      );
      assert.equal(completed?.status, 'ok',
        'Harness Voice v26 ' + label + ' run must succeed: ' + (completed?.error ?? completed?.status ?? 'missing run'));
      if (typeof completed.output === 'string' && completed.output.startsWith('Error:')) {
        throw new Error('Voice v26 ' + label + ' tool returned an error: ' + completed.output);
      }
      return completed;
    } finally {
      await evaluate("window.openBot.deleteHarnessRoutine(" + JSON.stringify(routine.id) + ")").catch(() => false);
      smokeRoutineIds.delete(routine.id);
    }
  };

  try {
    const setup = await evaluate("(async () => {"
      + "const api = window.openBot;"
      + "const existing = await api.listBots();"
      + "let bot = Array.isArray(existing) ? existing[0] : null;"
      + "let created = false;"
      + "if (!bot) { bot = await api.createBot({ name: 'Packaged Voice v26 smoke', providerId: 'xai' }); created = true; }"
      + "if (!bot || !bot.id) throw new Error('No bot available for the packaged Voice v26 Harness smoke');"
      // Initializes the real coordinator/runtime without sending a chat turn.
      + "const catalog = await api.listBotTools(bot.id);"
      + "return { botId: bot.id, created, hasVoiceTool: JSON.stringify(catalog).includes('voice_v26_session') };"
      + "})()");
    smokeBotId = setup?.botId ?? '';
    createdSmokeBot = setup?.created === true;
    assert.ok(smokeBotId, 'isolated packaged profile must provide a bot for the Harness tool path');
    assert.equal(setup?.hasVoiceTool, true, 'initialized coordinator tool catalog must include voice_v26_session');

    // Mark cleanup necessary before opening, so even a partially completed
    // routine is followed by a best-effort close before the temporary bot is deleted.
    smokeSessionMayBeOpen = true;
    const opened = await runVoiceTool('voice_v26_session', {
      action: 'open', sessionId: smokeSessionId, atMs: 0,
    }, 'open');
    const openedOutput = JSON.parse(opened.output ?? '{}');
    assert.equal(openedOutput.ok, true, 'local Voice v26 session tool must open the synthetic session');

    const hostDeadline = Date.now() + 10_000;
    let hostEntry = null;
    while (Date.now() < hostDeadline) {
      const rows = await evaluate("window.openBot.voiceV26List()");
      hostEntry = Array.isArray(rows)
        ? rows.find((row) => row.botId === smokeBotId && row.snapshot?.sessionId === smokeSessionId)
        : null;
      if (hostEntry) break;
      await sleep(150);
    }
    assert.ok(hostEntry, 'coordinator tool execution must publish a populated host-owned Voice v26 snapshot');
    assert.ok(Number.isFinite(hostEntry.snapshot.budgetMs) && hostEntry.snapshot.budgetMs > 0,
      'Voice v26 session snapshot must expose a positive latency budget');

    await runVoiceTool('voice_v26_session', {
      action: 'turn-latency',
      sessionId: smokeSessionId,
      turnId: 'packaged-smoke-turn',
      sttMs: 250,
      modelMs: hostEntry.snapshot.budgetMs * 2,
      ttsMs: 250,
      atMs: 2_000,
    }, 'latency');
    await runVoiceTool('voice_v26_status', {
      action: 'feed-level',
      sessionId: smokeSessionId,
      level: 0.72,
      speaking: 'true',
      atMs: 2_100,
    }, 'audio-level');

    const liveDeadline = Date.now() + 12_000;
    let livePanel = null;
    while (Date.now() < liveDeadline) {
      livePanel = await evaluate("(() => {"
        + "const root = document.querySelector('[data-testid=voice-v26-workspace]');"
        + "const latency = root?.querySelector('[data-testid=voice-v26-latency-meter]');"
        + "const audio = root?.querySelector('[data-testid=voice-v26-audio-meter]');"
        + "const resource = root?.querySelector('.voice-v26-detail--resource code');"
        + "return { populated: Boolean(root && latency && audio),"
        + " empty: Boolean(root?.querySelector('[data-testid=voice-v26-empty]')),"
        + " latencyRole: latency?.getAttribute('role') ?? '',"
        + " latencyNow: latency?.getAttribute('aria-valuenow') ?? '',"
        + " latencyText: latency?.getAttribute('aria-valuetext') ?? '',"
        + " overBudget: Boolean(latency?.classList.contains('is-over')),"
        + " audioRole: audio?.getAttribute('role') ?? '',"
        + " audioNow: audio?.getAttribute('aria-valuenow') ?? '',"
        + " resourceText: resource?.textContent ?? '' };"
        + "})()");
      if (livePanel?.populated) break;
      await sleep(200);
    }
    assert.equal(livePanel?.populated, true,
      'real coordinator snapshot must reach packaged Voice v26 renderer and mount both meters');
    assert.equal(livePanel?.empty, false, 'populated Voice v26 view must replace its empty state');
    assert.equal(livePanel?.latencyRole, 'meter', 'latency budget indicator must keep meter semantics');
    assert.equal(livePanel?.latencyNow, '100', 'over-budget latency must clamp accessible meter at 100');
    assert.match(livePanel?.latencyText ?? '', /[\d,]+ms\s*\/\s*[\d,]+ms/i,
      'latency meter must announce observed milliseconds and configured budget');
    assert.equal(livePanel?.overBudget, true, 'latency beyond budget must expose the over-budget visual state');
    assert.equal(livePanel?.audioRole, 'meter', 'synthetic level must reach the accessible audio meter');
    assert.ok(Number(livePanel?.audioNow) > 0, 'synthetic audio meter must expose a non-zero sample');
    assert.ok(livePanel?.resourceText.includes(smokeSessionId),
      'populated Voice panel must identify the coordinator session in its resource URI');

    // Capture actual coordinator-backed telemetry at desktop and mobile widths.
    await captureVoiceEvidence('populated', 'desktop', 1280, 900);
    await captureVoiceEvidence('populated', 'mobile', 390, 844);

    await runVoiceTool('voice_v26_session', {
      action: 'close', sessionId: smokeSessionId, atMs: 15_000,
    }, 'close');
    smokeSessionMayBeOpen = false;

    const closedDeadline = Date.now() + 10_000;
    let closedState = null;
    while (Date.now() < closedDeadline) {
      const rows = await evaluate("window.openBot.voiceV26List()");
      const remaining = Array.isArray(rows)
        && rows.some((row) => row.botId === smokeBotId && row.snapshot?.sessionId === smokeSessionId);
      const empty = await evaluate("Boolean(document.querySelector('[data-testid=voice-v26-empty]'))");
      closedState = { remaining, empty };
      if (!remaining && empty) break;
      await sleep(200);
    }
    assert.equal(closedState?.remaining, false,
      'close event must evict the host snapshot instead of leaving a stale session row');
    assert.equal(closedState?.empty, true,
      'packaged Voice renderer must return to its explicit empty state after close');
  } finally {
    if (smokeSessionMayBeOpen && smokeBotId) {
      await runVoiceTool('voice_v26_session', {
        action: 'close', sessionId: smokeSessionId, atMs: 20_000,
      }, 'cleanup-close').catch(() => undefined);
    }
    for (const routineId of smokeRoutineIds) {
      await evaluate("window.openBot.deleteHarnessRoutine(" + JSON.stringify(routineId) + ")").catch(() => false);
    }
    if (createdSmokeBot && smokeBotId) {
      await evaluate("window.openBot.deleteBot(" + JSON.stringify(smokeBotId) + ")").catch(() => false);
    }
  }

  console.log(`Packaged ${platform} Electron smoke passed: app.asar, renderer, preload, Browser fail-closed posture, Security → Vault, Memory keyboard navigation and Voice v26 read-only live telemetry round-trip; four visual captures.`);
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
