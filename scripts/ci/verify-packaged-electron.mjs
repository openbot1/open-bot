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
      else item.resolve(message.result);
    });
  });
}

function dispatchCdpCommand(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Timed out waiting for packaged CDP command: ${method}`));
    }, 5_000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await dispatchCdpCommand('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result?.exceptionDetails) throw new Error('Packaged renderer evaluation threw');
  return result?.result?.value;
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

  // Exercise the real sidebar route, not only the isolated MemoryView harness.
  const memoryNavOpened = await evaluate(`(() => {
    const menu = document.querySelector('[data-testid="sidebar-nav-menu"]');
    if (!menu) throw new Error('Packaged sidebar navigation menu is missing before Memory navigation');
    menu.click();
    return true;
  })()`);
  assert.equal(memoryNavOpened, true, 'packaged sidebar navigation menu must reopen for Memory');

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
    const memory = document.querySelector('[data-testid="sidebar-nav-dropdown"] [data-nav-key="memory"]');
    memory.click();
    return true;
  })()`);

  const memoryDeadline = Date.now() + 20_000;
  let memorySurface = null;
  while (Date.now() < memoryDeadline) {
    memorySurface = await evaluate(`(() => {
      const root = document.querySelector('.memory-workspace');
      if (!root) return null;
      const bounds = root.getBoundingClientRect();
      const tablist = root.querySelector('[data-testid="memory-tabs"][role="tablist"]');
      const tabs = tablist ? [...tablist.querySelectorAll('[role="tab"]')] : [];
      const selected = tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true');
      const panel = root.querySelector('[role="tabpanel"][id="memory-tab-panel"]');
      return {
        title: root.querySelector('h2')?.textContent?.trim() ?? '',
        visible: bounds.width > 0 && bounds.height > 0 && getComputedStyle(root).visibility !== 'hidden',
        tabCount: tabs.length,
        selectedCount: selected.length,
        selectedId: selected[0]?.id ?? '',
        panelLabelledBy: panel?.getAttribute('aria-labelledby') ?? '',
        noBotStateVisible: [...root.querySelectorAll('p')].some((p) => p.textContent?.trim().length > 0),
      };
    })()`);
    if (memorySurface?.title && memorySurface.tabCount > 0) break;
    await sleep(200);
  }
  assert.ok(memorySurface, 'packaged sidebar → Memory must mount the real MemoryView');
  assert.ok(memorySurface.title.length > 0, 'Memory workspace title must be localized and visible');
  assert.equal(memorySurface.visible, true, 'Memory workspace must be visible in packaged Electron');
  assert.equal(memorySurface.tabCount, 14, 'packaged Memory workspace must expose all 14 destinations');
  assert.equal(memorySurface.selectedCount, 1, 'exactly one Memory tab must be selected');
  assert.equal(memorySurface.panelLabelledBy, memorySurface.selectedId, 'Memory tabpanel must reference the selected tab');

  // Validate the real packaged route at a narrow mobile viewport. The 14-tab
  // rail is intentionally the horizontal scroll owner; the page itself must
  // not acquire horizontal overflow, and keyboard focus must reveal the last tab.
  await dispatchCdpCommand('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  try {
    // The packaged app was launched at desktop width for the shared smoke.
    // Recreate the icon-rail state that App initializes when first opened
    // below 760px; the product intentionally does not auto-toggle on resize.
    await evaluate(`(() => {
      const sidebar = document.querySelector('[data-testid="sidebar"]');
      const toggle = document.querySelector('[data-testid="sidebar-collapse-toggle"]');
      if (!sidebar || !toggle) throw new Error('Responsive sidebar or collapse control is missing');
      if (!sidebar.classList.contains('collapsed')) toggle.click();
      return true;
    })()`);
    const sidebarDeadline = Date.now() + 3_000;
    let sidebarCollapsed = false;
    while (Date.now() < sidebarDeadline) {
      sidebarCollapsed = await evaluate(`document.querySelector('[data-testid="sidebar"]')?.classList.contains('collapsed') === true`);
      if (sidebarCollapsed) break;
      await sleep(50);
    }
    assert.equal(sidebarCollapsed, true, '390px Memory acceptance must use the compact sidebar icon rail');
    const mobileLayout = await evaluate(`(() => {
      const sidebar = document.querySelector('[data-testid="sidebar"]');
      const root = document.querySelector('.memory-workspace');
      const tabs = root?.querySelector('[data-testid="memory-tabs"]');
      if (!sidebar || !root || !tabs) return null;
      return {
        viewportWidth: window.innerWidth,
        sidebarCollapsed: sidebar.classList.contains('collapsed'),
        sidebarWidth: sidebar.getBoundingClientRect().width,
        documentWidth: document.documentElement.scrollWidth,
        bodyWidth: document.body.scrollWidth,
        workspaceWidth: root.clientWidth,
        workspaceScrollWidth: root.scrollWidth,
        tabClientWidth: tabs.clientWidth,
        tabScrollWidth: tabs.scrollWidth,
        tabOverflowX: getComputedStyle(tabs).overflowX,
        firstTabId: tabs.querySelector('[data-memory-tab="memories"]')?.id ?? '',
        lastTabId: tabs.querySelector('[data-memory-tab="v11-panel"]')?.id ?? '',
      };
    })()`);
    assert.ok(mobileLayout, 'packaged Memory route must remain mounted at 390px');
    assert.equal(mobileLayout.viewportWidth, 390, 'packaged renderer must apply the 390px viewport');
    assert.ok(
      mobileLayout.documentWidth <= 391 && mobileLayout.bodyWidth <= 391,
      'Memory route must not introduce page-level horizontal overflow at 390px: ' + JSON.stringify(mobileLayout),
    );
    assert.ok(
      mobileLayout.workspaceScrollWidth <= mobileLayout.workspaceWidth + 1,
      'Memory workspace must fit its viewport without horizontal overflow: ' + JSON.stringify(mobileLayout),
    );
    assert.equal(mobileLayout.tabOverflowX, 'auto', '14-tab navigation rail must own horizontal scrolling');
    assert.ok(
      mobileLayout.tabScrollWidth > mobileLayout.tabClientWidth,
      'Memory tab rail must expose horizontal scrolling for all 14 destinations: ' + JSON.stringify(mobileLayout),
    );
    assert.ok(mobileLayout.firstTabId && mobileLayout.lastTabId, 'first and last Memory tabs must remain addressable at narrow width');
    const focusStart = await evaluate(`(() => {
      const tab = document.getElementById(${JSON.stringify(mobileLayout.firstTabId)});
      const tablist = tab?.closest('[role="tablist"]');
      if (!tab || !tablist) throw new Error('First Memory tab disappeared at mobile viewport');
      tab.focus();
      tab.scrollIntoView({ block: 'nearest', inline: 'start' });
      return {
        focusedFirst: document.activeElement === tab,
        selectedFirst: tab.getAttribute('aria-selected') === 'true',
        tabRailScrollLeft: tablist.scrollLeft,
      };
    })()`);
    assert.equal(focusStart.focusedFirst, true, 'mobile acceptance starts from the first Memory tab');
    assert.equal(focusStart.selectedFirst, true, 'first Memory tab is selected before the real key input');
    assert.ok(
      focusStart.tabRailScrollLeft <= 4,
      'test starts at the beginning of the horizontal tab rail (allowing a small border-rounding offset): ' + JSON.stringify(focusStart),
    );
    await dispatchCdpCommand('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'End',
      code: 'End',
      windowsVirtualKeyCode: 35,
      nativeVirtualKeyCode: 35,
    });
    await dispatchCdpCommand('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'End',
      code: 'End',
      windowsVirtualKeyCode: 35,
      nativeVirtualKeyCode: 35,
    });
    const mobileFocus = await evaluate(`(() => {
      const tablist = document.querySelector('.memory-workspace-tabs[role="tablist"]');
      const last = document.querySelector('.memory-workspace-tabs [data-memory-tab="v11-panel"]');
      return {
        focusedLast: document.activeElement === last,
        selectedLast: last?.getAttribute('aria-selected') === 'true',
        tabRailScrollLeft: tablist?.scrollLeft ?? 0,
        pageWidth: document.documentElement.scrollWidth,
      };
    })()`);
    assert.equal(mobileFocus.focusedLast, true, 'End key must focus the final Memory tab at 390px');
    assert.equal(mobileFocus.selectedLast, true, 'End key must select the final Memory tab at 390px');
    assert.ok(
      mobileFocus.tabRailScrollLeft > focusStart.tabRailScrollLeft + 50,
      'End key must scroll the rail substantially to reveal the final tab at 390px: ' + JSON.stringify({ focusStart, mobileFocus }),
    );
    assert.ok(mobileFocus.pageWidth <= 391, 'keyboard navigation must not cause page-level horizontal overflow');
    console.log(`Packaged ${platform} Memory mobile acceptance: `+JSON.stringify({layout:mobileLayout,focus:mobileFocus}));
  } finally {
    await dispatchCdpCommand('Emulation.clearDeviceMetricsOverride', {});
  }

  console.log(`Packaged ${platform} Electron smoke passed: app.asar, renderer, preload bridge, Settings → Security → Vault and sidebar → Memory (14 keyboard-operable tabs; 390px responsive/focus acceptance) are live.`);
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
