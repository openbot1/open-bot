/**
 * CDP smoke for v0.67a — MCP marketplace: search / tag filter /
 * per-server "View tools" panel, in the REAL Electron app under xvfb.
 *
 * Drives the MCP marketplace screen in the production build:
 * - Creates the sample bot from onboarding, opens MCP marketplace
 *   from the nav menu (registry pre-seeded with a fake stdio server
 *   plus a few catalogue entries).
 * - Searches "fake": only the fake server stays listed; clearing the
 *   search brings the others back.
 * - Clicks the "test" tag chip: only the fake server stays; "All"
 *   brings the others back.
 * - Clicks "View tools" on the fake server: the two fake tools
 *   (fake_echo with its `text` param, fake_no_args) appear.
 * - Clicks "View tools" on Brave Search (needs a key): the
 *   needs-key state appears and no probe is attempted.
 *
 * No provider / network is needed; the fake server is a local node
 * script speaking JSON-RPC over stdio. Fails on any uncaught
 * renderer exception.
 *
 * Skips when there is no DISPLAY — same convention as the other smokes.
 *
 * Run: xvfb-run -a node --test tests/mcp-marketplace-view-v067a-smoke.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { processGroupExists, signalAppProcessTree, waitForExit, waitForProcessGroupExit } from './process-tree.mjs';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';
import { readDevToolsPort } from './cdp-active-port.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const APP_DIR = path.join(REPO, 'apps', 'desktop');
const FAKE_SERVER = path.join(REPO, 'tests', 'mcp-marketplace-probe-fake-server.mjs');
const JS_TIMEOUT_MS = 15000;

const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const xdgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-mkt-v067a-smoke-xdg-'));
const cdpUserDataDir = path.join(xdgDir, 'electron-cdp-profile');
let child = null;
let childSpawnError = null;
let childExit = null;
let childStderr = '';
let cdpPort = null;
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];

// Pre-seed the marketplace registry before launch so the catalogue
// holds the fake probe server. userData is <XDG_CONFIG_HOME>/@open-bot/desktop
// for the dev app (package.json name "@open-bot/desktop"); seed the
// packaged name too, in case the app resolves it differently.
const REGISTRY = {
  servers: [
    {
      id: 'fake-tools',
      name: 'Fake Tools',
      description: 'Fake MCP server for the marketplace smoke test.',
      transport: 'stdio',
      command: process.execPath,
      args: [FAKE_SERVER, 'ok'],
      tags: ['test'],
    },
    {
      id: 'memory',
      name: 'Memory',
      description:
        'Official MCP reference server: a persistent knowledge graph the agent can remember facts in across sessions.',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-memory'],
      tags: ['memory', 'official'],
    },
    {
      id: 'brave-search',
      name: 'Brave Search',
      description: 'Official MCP reference server: web search via the Brave Search API.',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-brave-search'],
      needsKey:
        'BRAVE_API_KEY — a Brave Search API key (get one at https://brave.com/search/api/); set it as the BRAVE_API_KEY environment variable for this server in .open-bot/mcp.json',
      tags: ['web', 'search', 'official'],
    },
  ],
};
for (const appDir of ['@open-bot/desktop', 'open-bot']) {
  const dir = path.join(xdgDir, appDir, 'marketplace');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'mcp-servers.json'), JSON.stringify(REGISTRY, null, 2), 'utf8');
}

/* The isolated Chromium profile is passed via --user-data-dir. Seed it too:
 * Electron builds differ in whether app.getPath('userData') follows XDG or
 * the explicit profile root, and the smoke must work with either resolution.
 */
for (const appDir of ['', '@open-bot/desktop', 'open-bot']) {
  const dir = path.join(cdpUserDataDir, appDir, 'marketplace');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'mcp-servers.json'), JSON.stringify(REGISTRY, null, 2), 'utf8');
}

function evalJs(expression) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP evaluate timed out after ${JS_TIMEOUT_MS}ms: ${expression.slice(0, 120)}`));
    }, JS_TIMEOUT_MS);
    pending.set(id, (m) => {
      clearTimeout(timer);
      if (m.error) return reject(new Error(`CDP ${m.error.message ?? JSON.stringify(m.error)}`));
      const details = m.result?.exceptionDetails;
      if (details) return reject(new Error(`evaluate threw: ${JSON.stringify(details).slice(0, 500)}`));
      resolve(m.result?.result?.value);
    });
    ws.send(JSON.stringify({
      id,
      method: 'Runtime.evaluate',
      params: { expression, awaitPromise: true, returnByValue: true },
    }));
  });
}

function attachWs(pageUrl) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(pageUrl);
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP websocket failed to open'));
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') {
        pageExceptions.push(JSON.stringify(m.params?.exceptionDetails ?? m).slice(0, 1000));
        return;
      }
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m);
        pending.delete(m.id);
      }
    };
  });
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  let lastTargets = [];
  let lastFetchError = null;
  while (Date.now() < deadline) {
    if (childSpawnError || childExit) break;
    const port = cdpPort ?? readDevToolsPort(cdpUserDataDir);
    if (port === null) {
      lastFetchError = 'DevToolsActivePort not published yet';
    } else {
      cdpPort = port;
      try {
        const response = await fetch('http://127.0.0.1:' + port + '/json/list');
        if (!response.ok) {
          lastFetchError = 'HTTP ' + response.status;
        } else {
          const list = await response.json();
          lastTargets = Array.isArray(list)
            ? list.slice(0, 8).map((target) => ({ type: target.type, url: target.url }))
            : [];
          const main = Array.isArray(list)
            ? list.find((target) => target.type === 'page' && target.url.includes('index.html'))
            : null;
          if (main) { pageUrl = main.webSocketDebuggerUrl; break; }
        }
      } catch (error) {
        lastFetchError = error.name + ': ' + error.message;
      }
    }
    await sleep(500);
  }
  if (!pageUrl) {
    const exit = childExit ? JSON.stringify(childExit) : 'still-running';
    const stderrTail = childStderr.trim().slice(-3000) || '<empty>';
    throw new Error(
      'CDP page target (index.html) did not appear in ' + (CDP_DEADLINE_MS / 1000) + 's; ' +
      'port=' + (cdpPort ?? 'not-published') + '; pid=' + (child?.pid ?? 'unknown') + '; ' +
      'spawnError=' + (childSpawnError ?? 'none') + '; exit=' + exit + '; ' +
      'lastFetchError=' + (lastFetchError ?? 'none') + '; ' +
      'targets=' + JSON.stringify(lastTargets) + '; stderrTail=' + stderrTail,
    );
  }
  await attachWs(pageUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
  const mountDeadline = Date.now() + 30_000;
  while (Date.now() < mountDeadline) {
    const n = await evalJs(`document.getElementById('root')?.children.length ?? 0`);
    if (typeof n === 'number' && n > 0) return;
    await sleep(500);
  }
  throw new Error('React did not mount in the app window within 30s');
}

async function launchApp() {
  fs.mkdirSync(cdpUserDataDir, { recursive: true });
  fs.rmSync(path.join(cdpUserDataDir, 'DevToolsActivePort'), { force: true });
  childSpawnError = null;
  childExit = null;
  childStderr = '';
  cdpPort = null;
  child = spawn(ELECTRON, [
    '.',
    '--no-sandbox',
    '--remote-debugging-port=0',
    '--user-data-dir=' + cdpUserDataDir,
  ], {
    cwd: APP_DIR,
    env: { ...process.env, XDG_CONFIG_HOME: xdgDir, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.once('error', (error) => {
    childSpawnError = error.name + ': ' + error.message;
  });
  child.once('exit', (code, signal) => {
    childExit = { code, signal };
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    childStderr = (childStderr + chunk).slice(-8_000);
  });
  await connectCdp();
}

async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  pending.clear();
  if (!child) return;
  const proc = child;
  child = null;
  const pid = proc.pid;
  signalAppProcessTree(proc, 'SIGTERM');
  let [leaderExited, groupExited] = await Promise.all([
    waitForExit(proc, 5_000),
    waitForProcessGroupExit(pid, 5_000),
  ]);
  if (!leaderExited || !groupExited) {
    signalAppProcessTree(proc, 'SIGKILL');
    [leaderExited, groupExited] = await Promise.all([
      waitForExit(proc, 5_000),
      waitForProcessGroupExit(pid, 5_000),
    ]);
  }
  if (!leaderExited || !groupExited) {
    throw new Error('Marketplace Electron process tree did not exit after SIGTERM/SIGKILL; ' +
      'pid=' + (pid ?? 'unknown') + '; leaderExitCode=' + proc.exitCode +
      '; leaderSignal=' + proc.signalCode + '; groupStillExists=' + processGroupExists(pid));
  }
}

async function cdpCall(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP ${method} timed out after ${JS_TIMEOUT_MS}ms`));
    }, JS_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP ${message.error.message ?? JSON.stringify(message.error)}`));
      resolve(message.result ?? {});
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function captureMarketplaceEvidence() {
  if (process.env.MCP_MARKETPLACE_EVIDENCE !== '1') return;
  const artifactsDir = path.join(REPO, 'artifacts', 'ui-acceptance', 'mcp-marketplace');
  fs.mkdirSync(artifactsDir, { recursive: true });
  await cdpCall('Page.enable');

  const capture = async ({ width, height, mobile, filename }) => {
    await cdpCall('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
    });
    if (mobile) {
      await waitFor(
        `!!document.querySelector('[data-testid="sidebar"].collapsed')`,
        5_000,
        'responsive sidebar to collapse at the phone viewport',
      );
    } else {
      await sleep(250);
    }
    const layout = await evalJs(`(() => {
      const root = document.querySelector('[data-testid="mcp-marketplace-view"]');
      const grid = document.querySelector('[data-testid="mcp-marketplace-catalog"]');
      const sidebar = document.querySelector('[data-testid="sidebar"]');
      const sidebarBounds = sidebar?.getBoundingClientRect();
      const tabList = root?.querySelector('[role="tablist"]');
      const tabButton = tabList?.querySelector('[role="tab"]');
      const tabListBounds = tabList?.getBoundingClientRect();
      const tabButtonBounds = tabButton?.getBoundingClientRect();
      const bounds = root?.getBoundingClientRect();
      const overflowNodes = root && bounds
        ? [...root.querySelectorAll('*')].map((el) => {
            const rect = el.getBoundingClientRect();
            return {
              tag: el.tagName,
              className: typeof el.className === 'string' ? el.className : '',
              left: Math.round(rect.left),
              right: Math.round(rect.right),
              width: Math.round(rect.width),
              scrollWidth: el.scrollWidth,
              clientWidth: el.clientWidth,
            };
          }).filter((el) => el.right > bounds.right + 1 || el.scrollWidth > el.clientWidth + 1).slice(0, 12)
        : [];
      return {
        viewportWidth: window.innerWidth,
        rootTag: root?.tagName ?? null,
        mainCount: document.querySelectorAll('main').length,
        sidebarWidth: Math.round(sidebarBounds?.width ?? 0),
        sidebarHeight: Math.round(sidebarBounds?.height ?? 0),
        sidebarCollapsed: sidebar?.classList.contains('collapsed') ?? false,
        sidebarExpanded: sidebar?.querySelector('[data-testid="sidebar-collapse-toggle"]')?.getAttribute('aria-expanded') === 'true',
        rootWidth: root?.clientWidth ?? 0,
        rootScrollWidth: root?.scrollWidth ?? 0,
        catalogWidth: grid?.clientWidth ?? 0,
        catalogScrollWidth: grid?.scrollWidth ?? 0,
        serverCardCount: root?.querySelectorAll('[data-testid="mcp-marketplace-card"]').length ?? 0,
        serverCardNames: [...(root?.querySelectorAll('[data-testid="mcp-marketplace-card"] h3') ?? [])]
          .map((title) => title.firstChild?.textContent?.trim() ?? ''),
        visibleTitle: root?.querySelector('h2')?.textContent.trim() ?? '',
         titleWidth: root?.querySelector('h2')?.clientWidth ?? 0,
         titleScrollWidth: root?.querySelector('h2')?.scrollWidth ?? 0,
         titleFontSize: root?.querySelector('h2') ? getComputedStyle(root.querySelector('h2')).fontSize : 'missing',
         tabLabelOverflow: [...(root?.querySelectorAll('[role="tab"]') ?? [])].some((tab) => tab.scrollWidth > tab.clientWidth + 1),
        tabListHeight: Math.round(tabListBounds?.height ?? 0),
        tabButtonHeight: Math.round(tabButtonBounds?.height ?? 0),
        tabCount: root?.querySelectorAll('[role="tab"]').length ?? 0,
        overflowNodes,
      };
    })()`);
    assert.ok(layout.rootWidth > 0, 'marketplace root is present in the evidence capture');
    assert.equal(layout.rootTag, 'MAIN', 'Marketplace is exposed as the primary main landmark');
    assert.equal(layout.mainCount, 1, 'Marketplace exposes exactly one main landmark');
    if (mobile) {
      assert.ok(
        layout.sidebarCollapsed && layout.sidebarHeight <= 72,
        `phone Workbench sidebar collapses to its compact top rail: ${JSON.stringify(layout)}`,
      );
      assert.ok(
        layout.rootWidth >= width - 32,
        `phone Marketplace retains a near-full-width content area: ${JSON.stringify(layout)}`,
      );
    }
    assert.equal(layout.serverCardCount, 2, 'the production catalogue capture shows the two official reference servers');
    assert.deepEqual(layout.serverCardNames, ['Memory', 'Brave Search'], 'test-only Fake Tools fixture stays out of customer-facing screenshots');
    assert.ok(layout.tabCount === 2, 'MCP and Plugins tabs remain available');
    assert.ok(
      layout.tabListHeight >= 44 && layout.tabButtonHeight >= 36,
      `tab list and its hit targets retain usable height at ${width}px: ${JSON.stringify(layout)}`,
    );
     assert.ok(layout.titleWidth > 0 && layout.titleScrollWidth <= layout.titleWidth + 1, `route title fits without clipping or breaking a word at ${width}px: ${JSON.stringify(layout)}`);
     assert.ok(width > 600 || Number.parseFloat(layout.titleFontSize) <= 18, `phone title uses the compact size: ${JSON.stringify(layout)}`);
     assert.equal(layout.tabLabelOverflow, false, 'tab labels fit their own hit targets; the tab strip may scroll');
    assert.ok(
      layout.rootScrollWidth <= layout.rootWidth + 1,
      `marketplace route does not overflow horizontally at ${width}px: ${JSON.stringify(layout)}`,
    );
    assert.ok(
      layout.catalogScrollWidth <= layout.catalogWidth + 1,
      `catalog grid does not overflow horizontally at ${width}px: ${JSON.stringify(layout)}`,
    );
    const image = await cdpCall('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(artifactsDir, filename), Buffer.from(image.data, 'base64'));
    return { ...layout, file: filename, viewportHeight: height };
  };

  const desktop = await capture({
    width: 1440,
    height: 900,
    mobile: false,
    filename: 'mcp-marketplace-desktop-1440x900.png',
  });
  const mobile = await capture({
    width: 390,
    height: 844,
    mobile: true,
    filename: 'mcp-marketplace-mobile-390x844.png',
  });
  await cdpCall('Emulation.clearDeviceMetricsOverride');
  const manifest = {
    revision: process.env.MCP_MARKETPLACE_HEAD_SHA || null,
    route: 'MCP Marketplace',
    captures: { desktop, mobile },
    assertions: {
      serverCardsPresent: desktop.serverCardCount === 2 && mobile.serverCardCount === 2,
      fixtureExcludedFromEvidence: !desktop.serverCardNames.includes('Fake Tools') && !mobile.serverCardNames.includes('Fake Tools'),
      noHorizontalOverflow: desktop.rootScrollWidth <= desktop.rootWidth + 1
        && desktop.catalogScrollWidth <= desktop.catalogWidth + 1
        && mobile.rootScrollWidth <= mobile.rootWidth + 1
        && mobile.catalogScrollWidth <= mobile.catalogWidth + 1,
      phoneSidebarResponsive: mobile.sidebarCollapsed && mobile.sidebarHeight <= 72
        && mobile.rootWidth >= mobile.viewportWidth - 32,
      tabTargetsUsable: desktop.tabListHeight >= 44 && desktop.tabButtonHeight >= 36
        && mobile.tabListHeight >= 44 && mobile.tabButtonHeight >= 36,
    },
  };
  fs.writeFileSync(
    path.join(artifactsDir, 'mcp-marketplace-evidence.json'),
    JSON.stringify(manifest, null, 2),
    'utf8',
  );
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evalJs(expression);
      if (last) return last;
    } catch {
      // Page busy / reloading — keep polling.
    }
    await sleep(300);
  }
  throw new Error(`timed out waiting for: ${label} (last value: ${JSON.stringify(last)})`);
}

async function clickButtonByText(text) {
  return evalJs(`(() => {
    const b = [...document.querySelectorAll('button')].find((el) => el.textContent.includes(${JSON.stringify(text)}));
    if (!b || b.disabled) return false;
    b.click();
    return true;
  })()`);
}

/** Type into a React-controlled <input>/<textarea> (native setter + input event). */
async function typeInto(selector, text) {
  return evalJs(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, ${JSON.stringify(text)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
}

test.before(async () => {
  if (!hasDisplay) return;
  await launchApp();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(xdgDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\n')}`);
});

test('smoke: marketplace search + tag filter + View tools on a fake server', { skip: !hasDisplay }, async () => {
  // Fresh profile → onboarding → one-click sample bot.
  await waitFor(`!!document.querySelector('.onboarding')`, 30_000, 'onboarding on a fresh profile');
  assert.equal(await clickButtonByText('Tạo bot mẫu'), true, 'clicking the sample-bot button');
  await waitFor(
    `!document.querySelector('.onboarding') && !!document.querySelector('.chat-input textarea')`,
    30_000,
    'chat to appear after sample-bot creation',
  );

  // Open MCP marketplace from the Workbench's native tools disclosure.
  assert.equal(
    await evalJs(`(() => {
      const details = document.querySelector('[data-testid="workspace-tools"]');
      const summary = details?.querySelector('summary');
      if (!details || !summary) return false;
      if (!details.open) summary.click();
      return true;
    })()`),
    true,
    'opening the Workbench tools disclosure',
  );
  await waitFor(`!!document.querySelector('[data-testid="workspace-nav-scroll"]')`, 10_000, 'tools navigation to be available');
  assert.equal(
    await evalJs(`(() => { const b = document.querySelector('[data-nav-key="mcp"]'); if (!b) return false; b.click(); return true; })()`),
    true,
    'picking MCP marketplace in the Workbench tools menu',
  );
  await waitFor(`document.body.textContent.includes('Fake Tools')`, 15_000, 'fake server to list');

  // Search: only the fake server matches "fake". (The page has other
  // search boxes — bot list, threads — so select this one by test id.)
  assert.equal(await typeInto('[data-testid="mcp-marketplace-search"]', 'fake'), true, 'typing into the search box');
  await waitFor(
    `(() => { const t = [...document.querySelectorAll('.panel .card h3')].map((h) => h.textContent); return t.length === 1 && t[0].includes('Fake Tools'); })()`,
    10_000,
    'search "fake" to leave only the fake server',
  );
  assert.equal(await typeInto('[data-testid="mcp-marketplace-search"]', ''), true, 'clearing the search box');
  await waitFor(
    `[...document.querySelectorAll('.panel .card h3')].some((h) => h.textContent.includes('Memory'))`,
    10_000,
    'Memory server to come back after clearing the search',
  );

  // Tag chip: "test" leaves only the fake server; "All" restores the list.
  assert.equal(await clickButtonByText('test'), true, 'clicking the test tag chip');
  await waitFor(
    `(() => { const t = [...document.querySelectorAll('.panel .card h3')].map((h) => h.textContent); return t.length === 1 && t[0].includes('Fake Tools'); })()`,
    10_000,
    'tag "test" to leave only the fake server',
  );
  assert.equal(await clickButtonByText('Tất cả'), true, 'clicking the All tag chip');
  await waitFor(
    `[...document.querySelectorAll('.panel .card h3')].some((h) => h.textContent.includes('Brave Search'))`,
    10_000,
    'Brave Search to come back after selecting All tags',
  );

  // View tools on the fake server: both fake tools + the `text` param show up.
  assert.equal(await clickButtonByText('Xem tools'), true, 'clicking View tools on the fake server');
  await waitFor(`document.body.textContent.includes('fake_echo')`, 20_000, 'fake_echo tool to appear');
  await waitFor(`document.body.textContent.includes('fake_no_args')`, 10_000, 'fake_no_args tool to appear');
  assert.ok(
    await evalJs(`document.body.textContent.includes('text')`),
    'the fake_echo text param is shown',
  );

  // View tools on Brave Search (needs a key): needs-key state, no probe.
  assert.equal(
    await evalJs(`(() => {
      const card = [...document.querySelectorAll('.panel .card')].find((c) => c.textContent.includes('Brave Search'));
      if (!card) return false;
      const b = [...card.querySelectorAll('button')].find((el) => el.textContent.includes('Xem tools'));
      if (!b || b.disabled) return false;
      b.click();
      return true;
    })()`),
    true,
    'clicking View tools on Brave Search',
  );
  await waitFor(
    `document.body.textContent.includes('cần credential')`,
    20_000,
    'needs-key state to appear for Brave Search',
  );
  // The fake server has served its purpose: probe behavior is verified above.
  // Capture a clean catalogue with official reference entries only; never leak
  // runner-local paths from the test fixture into product screenshots.
  assert.equal(
    await evalJs(`(() => {
      const card = [...document.querySelectorAll('.mcp-marketplace-card')]
        .find((item) => item.textContent.includes('Brave Search'));
      const button = [...(card?.querySelectorAll('button') ?? [])]
        .find((item) => item.textContent.includes('tools'));
      if (!button) return false;
      button.click();
      return true;
    })()`),
    true,
    'closing the needs-key inspector before visual capture',
  );
  await waitFor('!document.querySelector(".mcp-marketplace-card__tools")', 5_000,
    'all probe inspectors to close before visual capture');
  assert.equal(await clickButtonByText('official'), true, 'filter the screenshot to official reference servers');
  await waitFor(`(() => {
    const cards = [...document.querySelectorAll('[data-testid="mcp-marketplace-card"] h3')]
      .map((title) => title.firstChild?.textContent?.trim() ?? '');
    return cards.length === 2 && cards.includes('Memory') && cards.includes('Brave Search')
      && !document.body.textContent.includes('Fake Tools');
  })()`, 10_000, 'official Memory and Brave Search cards to become the clean capture set');
  await captureMarketplaceEvidence();

  const pressMarketplaceTabKey = async (tabId, key) => evalJs(`(() => {
    const tab = document.getElementById(${JSON.stringify(tabId)});
    if (!tab) return false;
    tab.focus();
    tab.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true }));
    return true;
  })()`);
  const selectedTabState = (tabId) => `(() => {
    const tab = document.getElementById(${JSON.stringify(tabId)});
    const panel = tab && document.getElementById(tab.getAttribute('aria-controls'));
    const other = document.getElementById(${JSON.stringify('mcp-marketplace-tab-mcp')}) === tab
      ? document.getElementById('mcp-marketplace-tab-plugins')
      : document.getElementById('mcp-marketplace-tab-mcp');
    return !!tab && document.activeElement === tab && tab.getAttribute('aria-selected') === 'true'
      && tab.tabIndex === 0 && !!panel && panel.getAttribute('aria-labelledby') === tab.id
      && !panel.hidden && !!other && other.tabIndex === -1 && other.getAttribute('aria-selected') === 'false';
  })()`;

  assert.equal(await pressMarketplaceTabKey('mcp-marketplace-tab-mcp', 'ArrowRight'), true, 'ArrowRight starts from the MCP tab');
  await waitFor(selectedTabState('mcp-marketplace-tab-plugins'), 5_000, 'ArrowRight selects and focuses Plugins with its panel linked');
  assert.equal(await pressMarketplaceTabKey('mcp-marketplace-tab-plugins', 'ArrowLeft'), true, 'ArrowLeft starts from Plugins');
  await waitFor(selectedTabState('mcp-marketplace-tab-mcp'), 5_000, 'ArrowLeft returns focus and selection to MCP');
  assert.equal(await pressMarketplaceTabKey('mcp-marketplace-tab-mcp', 'End'), true, 'End starts from MCP');
  await waitFor(selectedTabState('mcp-marketplace-tab-plugins'), 5_000, 'End moves focus and selection to the final tab');
  assert.equal(await pressMarketplaceTabKey('mcp-marketplace-tab-plugins', 'Home'), true, 'Home starts from Plugins');
  await waitFor(selectedTabState('mcp-marketplace-tab-mcp'), 5_000, 'Home returns focus and selection to the first tab');
});
