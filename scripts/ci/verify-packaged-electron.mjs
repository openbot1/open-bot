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
    const menu = document.querySelector('[data-testid="workspace-tools-toggle"]');
    if (!menu) throw new Error('Packaged sidebar navigation menu is missing');
    menu.click();
    return true;
  })()`);
  assert.equal(navOpened, true, 'packaged sidebar navigation menu must open');

  const settingsNavDeadline = Date.now() + 5_000;
  let settingsNavReady = false;
  while (Date.now() < settingsNavDeadline) {
    settingsNavReady = await evaluate(`Boolean(
      document.querySelector('[data-testid="workspace-nav-scroll"] [data-nav-key="settings"]')
    )`);
    if (settingsNavReady) break;
    await sleep(100);
  }
  assert.equal(settingsNavReady, true, 'packaged navigation menu must expose Settings');
  await evaluate(`(() => {
    const settings = document.querySelector('[data-testid="workspace-nav-scroll"] [data-nav-key="settings"]');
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
    const menu = document.querySelector('[data-testid="workspace-tools-toggle"]');
    if (!menu) throw new Error('Packaged sidebar navigation menu is missing');
    menu.click();
    return true;
  })()`);
  assert.equal(memoryNavOpened, true, 'packaged navigation menu must open for Memory');

  const memoryNavDeadline = Date.now() + 5_000;
  let memoryNavReady = false;
  while (Date.now() < memoryNavDeadline) {
    memoryNavReady = await evaluate(`Boolean(
      document.querySelector('[data-testid="workspace-nav-scroll"] [data-nav-key="memory"]')
    )`);
    if (memoryNavReady) break;
    await sleep(100);
  }
  assert.equal(memoryNavReady, true, 'packaged navigation menu must expose Memory');
  await evaluate(`(() => {
    const item = document.querySelector('[data-testid="workspace-nav-scroll"] [data-nav-key="memory"]');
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
      const groups = Array.from(workspace?.querySelectorAll('[data-testid="memory-group-navigation"] button') ?? []);
      const selected = tabs.filter((item) => item.getAttribute('aria-selected') === 'true');
      const visibleTabs = tabs.filter((item) => !item.hidden);
      const panel = workspace?.querySelector('[role="tabpanel"]');
      return {
        tabCount: tabs.length,
        selectedCount: selected.length,
        selectedId: selected[0]?.id ?? '',
        panelLabelledBy: panel?.getAttribute('aria-labelledby') ?? '',
        firstTabId: visibleTabs[0]?.id ?? '',
        visibleTabIds: visibleTabs.map((item) => item.id),
        groupCount: groups.length,
        activeGroupCount: groups.filter((item) => item.getAttribute('aria-pressed') === 'true').length,
        width: window.innerWidth,
        tabOverflowX: tablist ? getComputedStyle(tablist).overflowX : '',
        documentWidth: document.documentElement.scrollWidth,
        sidebarCollapsed: document.querySelector('[data-testid="sidebar"]')?.classList.contains('collapsed') === true,
      };
    })()`);
    assert.ok(memorySurface, 'Memory workspace must expose its mobile navigation surface');
    assert.equal(memorySurface.tabCount, 14, 'Memory workspace must render all 14 tab destinations');
    assert.equal(memorySurface.groupCount, 4, 'Memory workspace must expose four task-oriented groups');
    assert.equal(memorySurface.activeGroupCount, 1, 'Memory workspace must expose one active group');
    assert.equal(memorySurface.visibleTabIds.length, 3, 'Core group must expose only its three destinations');
    assert.equal(memorySurface.selectedCount, 1, 'Memory workspace must expose exactly one selected tab');
    assert.equal(memorySurface.panelLabelledBy, memorySurface.selectedId, 'Memory panel must be labelled by its selected tab');
    assert.equal(memorySurface.width, 390, 'CDP viewport must be 390px wide');
    assert.equal(memorySurface.documentWidth <= 391, true, 'Memory mobile route must not overflow horizontally');
    assert.equal(memorySurface.tabOverflowX, 'auto', 'Memory tabs must retain a safe horizontal overflow policy');
    assert.equal(memorySurface.sidebarCollapsed, true, 'Memory route must use the collapsed mobile sidebar');

    const memoryGroups = [
      { id: 'core', tabIds: ['memory-tab-memories', 'memory-tab-blocks', 'memory-tab-blocks-editor'] },
      { id: 'structure', tabIds: ['memory-tab-graph', 'memory-tab-v2', 'memory-tab-v3', 'memory-tab-v5'] },
      { id: 'history', tabIds: ['memory-tab-verbatim', 'memory-tab-notes', 'memory-tab-timeline'] },
      { id: 'advanced', tabIds: ['memory-tab-letta', 'memory-tab-v10', 'memory-tab-v11', 'memory-tab-v11-panel'] },
    ];
    const selectMemoryGroup = async (group) => {
      const clicked = await evaluate(`(() => {
        const button = document.querySelector('[data-testid="memory-group-${group.id}"]');
        button?.click();
        return Boolean(button);
      })()`);
      assert.equal(clicked, true, `${group.id}: group selector must be clickable before keyboard navigation`);
      await sleep(100);
      const state = await evaluate(`(() => {
        const tabs = Array.from(document.querySelectorAll('.memory-workspace [role="tab"]'));
        const visible = tabs.filter((tab) => !tab.hidden);
        const first = visible[0];
        first?.focus();
        return {
          activeGroups: Array.from(document.querySelectorAll('[data-testid="memory-group-navigation"] button'))
            .filter((button) => button.getAttribute('aria-pressed') === 'true').length,
          visibleIds: visible.map((tab) => tab.id),
          focusedId: document.activeElement?.id ?? '',
          selectedIds: tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true').map((tab) => tab.id),
        };
      })()`);
      assert.equal(state.activeGroups, 1, `${group.id}: exactly one memory group must be active`);
      assert.deepEqual(state.visibleIds, group.tabIds, `${group.id}: only its own destinations must be visible`);
      assert.equal(state.focusedId, group.tabIds[0], `${group.id}: focus must start at the first destination`);
      assert.deepEqual(state.selectedIds, [group.tabIds[0]], `${group.id}: its first destination must be the only selected tab`);
    };

    const memoryKeyCodes = { ArrowRight: 39, ArrowLeft: 37, Home: 36, End: 35 };
    const assertMemoryTabMove = async (key, expectedId, group, description) => {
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
        const visible = tabs.filter((tab) => !tab.hidden);
        return {
          focusedId: document.activeElement?.id ?? '',
          selectedIds: tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true').map((tab) => tab.id),
          visibleIds: visible.map((tab) => tab.id),
          tabCount: tabs.length,
        };
      })()`);
      assert.equal(state.tabCount, 14, `${description}: all 14 Memory destinations must remain rendered`);
      assert.deepEqual(state.visibleIds, group.tabIds, `${description}: keyboard navigation must stay inside ${group.id}`);
      assert.equal(state.focusedId, expectedId, `${description}: keyboard focus must move to the expected tab`);
      assert.deepEqual(state.selectedIds, [expectedId], `${description}: focused and selected tabs must stay synchronized`);
    };

    const core = memoryGroups[0];
    await selectMemoryGroup(core);
    await assertMemoryTabMove('ArrowRight', 'memory-tab-blocks', core, 'Core ArrowRight');
    await assertMemoryTabMove('ArrowLeft', 'memory-tab-memories', core, 'Core ArrowLeft');
    await assertMemoryTabMove('End', 'memory-tab-blocks-editor', core, 'Core End');
    await assertMemoryTabMove('ArrowRight', 'memory-tab-memories', core, 'Core ArrowRight wrap-around');
    await assertMemoryTabMove('ArrowLeft', 'memory-tab-blocks-editor', core, 'Core ArrowLeft wrap-around');
    await assertMemoryTabMove('Home', 'memory-tab-memories', core, 'Core Home');

    const structure = memoryGroups[1];
    await selectMemoryGroup(structure);
    await assertMemoryTabMove('ArrowRight', 'memory-tab-v2', structure, 'Structure ArrowRight');
    await assertMemoryTabMove('End', 'memory-tab-v5', structure, 'Structure End');

    const history = memoryGroups[2];
    await selectMemoryGroup(history);
    await assertMemoryTabMove('ArrowRight', 'memory-tab-notes', history, 'History ArrowRight');
    await assertMemoryTabMove('End', 'memory-tab-timeline', history, 'History End');

    const advanced = memoryGroups[3];
    await selectMemoryGroup(advanced);
    await assertMemoryTabMove('End', 'memory-tab-v11-panel', advanced, 'Advanced End');
    await assertMemoryTabMove('ArrowRight', 'memory-tab-letta', advanced, 'Advanced ArrowRight wrap-around');
    await assertMemoryTabMove('ArrowLeft', 'memory-tab-v11-panel', advanced, 'Advanced ArrowLeft wrap-around');
    await assertMemoryTabMove('Home', 'memory-tab-letta', advanced, 'Advanced Home');
  } finally {
    if (memoryMetricsApplied) {
      await sendCommand('Emulation.clearDeviceMetricsOverride', {}).catch(() => {});
    }
  }

  console.log(`Packaged ${platform} Electron smoke passed: app.asar, renderer, preload, Browser egress IPC, Security → Vault and Browser status card are live.`);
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
