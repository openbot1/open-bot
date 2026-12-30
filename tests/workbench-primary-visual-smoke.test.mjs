/**
 * Full-shell workbench acceptance in a real Electron renderer.
 *
 * This is intentionally not a source-contract or component-only test. It boots
 * the packaged app in a fresh profile, creates the onboarding sample agent,
 * exercises native disclosure + the session inspector, verifies the mobile
 * drawer and composer geometry, and captures the complete shell at desktop and
 * phone dimensions for independent visual review.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';
import { readDevToolsPort } from './cdp-active-port.mjs';
import { createCdpHarness, isEvalBusy } from './cdp-wait.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const APP_DIR = path.join(REPO, 'apps', 'desktop');
const JS_TIMEOUT_MS = 15_000;
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const profileRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workbench-main-'));
const userDataDir = path.join(profileRoot, 'profile');
const xdgDir = path.join(profileRoot, 'xdg');
fs.mkdirSync(userDataDir, { recursive: true });
fs.mkdirSync(xdgDir, { recursive: true });

let child = null;
let ws = null;
let cdp = null;
const pageExceptions = [];

async function evalJs(expression) {
  assert.ok(cdp, 'CDP must be connected before evaluation');
  return cdp.evalJsStrict(expression, JS_TIMEOUT_MS);
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await cdp.evalJs(expression);
      if (!isEvalBusy(last) && last) return last;
    } catch {
      // React may be applying a state update or Electron may be navigating.
    }
    await sleep(200);
  }
  throw new Error('timed out waiting for ' + label + '; last value: ' + String(last));
}

async function attachCdp() {
  const portDeadline = Date.now() + CDP_DEADLINE_MS;
  let port = null;
  while (Date.now() < portDeadline) {
    port = readDevToolsPort(userDataDir);
    if (port !== null) break;
    await sleep(200);
  }
  assert.ok(port, 'Electron did not publish DevToolsActivePort');

  const pageDeadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  while (Date.now() < pageDeadline) {
    try {
      const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      const page = targets.find((target) => target.type === 'page' && target.url.includes('index.html'));
      if (page) {
        pageUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // Wait for Chromium to publish the page target.
    }
    await sleep(200);
  }
  assert.ok(pageUrl, 'Electron index.html page target did not appear');

  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('workbench CDP websocket failed')), { once: true });
  });
  cdp = createCdpHarness((message) => ws.send(message), { evaluateTimeoutMs: JS_TIMEOUT_MS });
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1_000));
      return;
    }
    cdp.handleMessage(message);
  });
  // Cold Electron startup under the complete CI suite can delay Runtime.enable.
  // Keep the handshake bounded while tolerating a loaded renderer process.
  await cdp.cdpCall('Runtime.enable', {}, 15_000);
  await cdp.waitFor('document.getElementById("root")?.children.length > 0', 30_000, 'React root to mount');
}

async function launchApp() {
  assert.ok(fs.existsSync(ELECTRON), 'Electron binary missing at ' + ELECTRON);
  child = spawn(
    ELECTRON,
    ['.', '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + userDataDir],
    {
      cwd: APP_DIR,
      env: { ...process.env, XDG_CONFIG_HOME: xdgDir, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  child.stderr.on('data', () => {});
  await attachCdp();
}

async function clickTestId(testId) {
  const selector = JSON.stringify('[data-testid="' + testId + '"]');
  return evalJs('(() => { const element = document.querySelector(' + selector
    + '); if (!element || element.disabled) return false; element.click(); return true; })()');
}

async function pressSpaceOn(selector) {
  const focused = await evalJs('(() => { const element = document.querySelector('
    + JSON.stringify(selector) + '); if (!element) return false; element.focus(); return document.activeElement === element; })()');
  assert.equal(focused, true, 'native disclosure summary receives focus');
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32,
  });
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32,
  });
}

async function setViewport(width, height, mobile) {
  await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile,
  });
  await sleep(350);
  await waitFor('window.innerWidth === ' + width + ' && window.innerHeight === ' + height,
    5_000, width + 'x' + height + ' viewport');
}

async function readLayout() {
  return evalJs('(() => {'
    + 'const root = document.querySelector("[data-testid=\\\"app-shell\\\"]");'
    + 'const sidebar = document.querySelector("[data-testid=\\\"sidebar\\\"]");'
    + 'const controlled = document.getElementById("workspace-sidebar-scroll");'
    + 'const toggle = document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]");'
    + 'const chat = document.querySelector("[data-testid=\\\"chat-workbench\\\"]");'
    + 'const composer = document.querySelector(".chat-workbench-main .chat-input");'
    + 'const inspector = document.querySelector("[data-testid=\\\"chat-context-panel\\\"]");'
    + 'const inspectorButton = document.querySelector("[data-testid=\\\"chat-context-toggle\\\"]");'
    + 'const primary = [...document.querySelectorAll(".workspace-primary-nav .workspace-nav-row")];'
    + 'const controlledRect = controlled?.getBoundingClientRect();'
    + 'const primaryRects = primary.map((row) => row.getBoundingClientRect());'
    + 'const primaryGeometry = primaryRects.map((rect) => ({ left: Math.round(rect.left), top: Math.round(rect.top), right: Math.round(rect.right), bottom: Math.round(rect.bottom), width: Math.round(rect.width), height: Math.round(rect.height) }));'
    + 'const controlledScroll = controlled && controlledRect ? { scrollTop: controlled.scrollTop, clientHeight: controlled.clientHeight, scrollHeight: controlled.scrollHeight, top: Math.round(controlledRect.top), bottom: Math.round(controlledRect.bottom) } : null;'
    + 'const primaryRowsVisible = primary.length === 7 && !!controlledRect && primaryRects.every((rect) => rect.width > 0 && rect.height > 0 && rect.top >= controlledRect.top - 1 && rect.bottom <= Math.min(controlledRect.bottom, window.innerHeight) + 1);'
    + 'const conversations = document.querySelector(".workspace-conversations");'
    + 'const tools = document.querySelector(".workspace-tools");'
    + 'const conversationsRect = conversations?.getBoundingClientRect();'
    + 'const toolsRect = tools?.getBoundingClientRect();'
    + 'const selectedThread = [...document.querySelectorAll(".workspace-conversation-row[aria-current=\\\"true\\\"]")];'
    + 'const composerRect = composer?.getBoundingClientRect();'
    + 'const inspectorRect = inspector?.getBoundingClientRect();'
    + 'const sidebarFooter = document.querySelector(".workspace-sidebar-footer");'
    + 'const localIndicator = sidebarFooter?.querySelector(".workspace-local-indicator");'
    + 'const localNote = sidebarFooter?.querySelector("small");'
    + 'const sidebarFooterBackground = sidebarFooter ? getComputedStyle(sidebarFooter).backgroundColor : "";'
    + 'const sidebarFooterLabelColor = localIndicator ? getComputedStyle(localIndicator).color : "";'
    + 'const sidebarFooterNoteColor = localNote ? getComputedStyle(localNote).color : "";'
    + 'return { width: window.innerWidth, height: window.innerHeight,'
    + 'rootPresent: !!root, rootScrollWidth: root?.scrollWidth ?? -1,'
    + 'sidebarWidth: sidebar?.getBoundingClientRect().width ?? -1,'
    + 'drawerExpanded: toggle?.getAttribute("aria-expanded") ?? null,'
    + 'controlledVisible: !!controlled && controlled.getClientRects().length > 0,'
    + 'chatPresent: !!chat, chatHeading: chat?.querySelector(".workspace-chat-header h2")?.textContent.trim() ?? "",'
    + 'composerPresent: !!composer, composerVisible: !!composerRect && composerRect.height > 0 && composerRect.top < window.innerHeight,'
    + 'inspectorExpanded: inspectorButton?.getAttribute("aria-expanded") ?? null,'
    + 'inspectorHidden: inspector?.hidden ?? true,'
    + 'inspectorAboveComposer: !!inspectorRect && !!composerRect && inspectorRect.bottom <= composerRect.top + 1,'
    + 'primaryCount: primary.length, primaryLabels: primary.map((b) => b.getAttribute("aria-label") || b.textContent.trim()),'
    + 'primaryRowsVisible, primaryGeometry, controlledScroll,'
    + 'sidebarConversationBottom: conversationsRect?.bottom ?? -1,'
    + 'sidebarToolsTop: toolsRect?.top ?? -1,'
    + 'sidebarToolsVisible: !!toolsRect && toolsRect.height > 0,'
    + 'sidebarConversationToolsOverlap: !!conversationsRect && !!toolsRect && conversationsRect.bottom > toolsRect.top + 1,'
    + 'selectedThreads: selectedThread.length,'
    + 'composerName: document.querySelector(".chat-input textarea")?.getAttribute("aria-label") ?? null,'
    + 'sidebarFooterBackground, sidebarFooterLabelColor, sidebarFooterNoteColor,'
    + 'pageHorizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };'
    + '})()');
}

function parseComputedColor(value) {
  const open = value.indexOf('(');
  const close = value.lastIndexOf(')');
  assert.ok(open >= 0 && close > open, 'computed color is a resolved rgb/rgba value: ' + value);
  const channels = value.slice(open + 1, close).split(',').map((part) => Number(part.trim()));
  return {
    r: channels[0],
    g: channels[1],
    b: channels[2],
    a: channels.length > 3 ? channels[3] : 1,
  };
}

function relativeLuminance({ r, g, b }) {
  const linear = (channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function computedContrastRatio(foreground, background) {
  const fg = parseComputedColor(foreground);
  const bg = parseComputedColor(background);
  const alpha = fg.a;
  const composited = {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
  };
  const first = relativeLuminance(composited);
  const second = relativeLuminance(bg);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

async function capture(name) {
  await cdp.cdpCall('Page.enable');
  const result = await cdp.cdpCall('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
    fromSurface: true,
  }, 20_000);
  assert.ok(result?.data, 'Chromium must return screenshot bytes for ' + name);
  const directory = path.join(REPO, 'artifacts', 'ui-acceptance', 'workbench-main');
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, name);
  fs.writeFileSync(file, Buffer.from(result.data, 'base64'));
  assert.ok(fs.statSync(file).size > 5_000, 'full-screen screenshot must contain rendered pixels: ' + name);
}

async function quitApp() {
  if (ws) {
    try { ws.close(); } catch { /* already closed */ }
    ws = null;
  }
  cdp?.clearPending();
  cdp = null;
  if (!child) return;
  const proc = child;
  child = null;
  if (proc.exitCode !== null || proc.signalCode !== null) return;
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  proc.kill('SIGTERM');
  const didExit = await Promise.race([exited.then(() => true), sleep(5_000).then(() => false)]);
  if (!didExit && proc.exitCode === null && proc.signalCode === null) {
    proc.kill('SIGKILL');
    await Promise.race([exited, sleep(2_000)]);
  }
}

test.before(async () => {
  if (!hasDisplay) return;
  await launchApp();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(profileRoot, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, 'renderer exceptions: ' + pageExceptions.slice(0, 3).join('\n'));
});

test('real Electron full workbench: desktop, inspector, collapsed and expanded mobile navigation', {
  skip: !hasDisplay,
}, async () => {
  await waitFor('!!document.querySelector(".onboarding")', 30_000, 'fresh-profile onboarding');
  assert.equal(await evalJs('(() => { const button = document.querySelector(".onboarding .row button.btn"); if (!button || button.disabled) return false; button.click(); return true; })()'),
    true, 'create a sample agent in the isolated profile');
  await waitFor('!document.querySelector(".onboarding")'
    + ' && !!document.querySelector("[data-testid=\\\"chat-workbench\\\"]")'
    + ' && !!document.querySelector(".chat-input textarea")',
  45_000, 'main chat workbench and composer');
  const manualLight = await evalJs('(() => {'
    + 'document.documentElement.setAttribute("data-theme", "light");'
    + 'const root = getComputedStyle(document.documentElement);'
    + 'return { accent: root.getPropertyValue("--accent").trim(),'
    + 'bubbleUser: root.getPropertyValue("--bubble-user").trim() };'
    + '})()');
  assert.equal(manualLight.accent.toUpperCase(), '#17171A',
    'Manual Light accent resolves to Obsidian ink in real Chromium: ' + JSON.stringify(manualLight));
  assert.equal(manualLight.bubbleUser.toUpperCase(), '#17171A',
    'Manual Light user surface resolves to Obsidian ink in real Chromium: ' + JSON.stringify(manualLight));
  await capture('workbench-manual-light-1440x900.png');
  await evalJs('document.documentElement.removeAttribute("data-theme")');


  const desktopLayout = await readLayout();
  assert.equal(desktopLayout.rootPresent, true, 'application shell is mounted');
  assert.equal(desktopLayout.chatPresent, true, 'primary chat workbench is mounted');
  assert.equal(desktopLayout.composerPresent, true, 'composer is present');
  assert.ok(desktopLayout.composerName, 'composer has an accessible name');
  assert.equal(desktopLayout.pageHorizontalOverflow, false, 'desktop has no page-level horizontal overflow');
  assert.equal(desktopLayout.primaryCount, 7, 'seven primary workspace destinations are rendered');
  assert.ok(desktopLayout.primaryLabels.every(Boolean), 'every primary destination has an accessible name');
  assert.equal(desktopLayout.sidebarToolsVisible, true, 'secondary destinations remain visible below the conversation list');
  assert.equal(desktopLayout.sidebarConversationToolsOverlap, false,
    'empty conversation state never overlaps the Tools & Destinations disclosure: ' + JSON.stringify({
      conversationsBottom: desktopLayout.sidebarConversationBottom,
      toolsTop: desktopLayout.sidebarToolsTop,
    }));

  // Exercise the real native disclosure with the keyboard, not .click().
  await pressSpaceOn('[data-testid="workspace-tools-toggle"]');
  await waitFor('document.querySelector("[data-testid=\\\"workspace-tools\\\"]")?.open === true',
    3_000, 'Tools & destinations disclosure to open by Space');
  const disclosure = await evalJs('document.querySelector("[data-testid=\\\"workspace-tools\\\"]")?.open === true');
  assert.equal(disclosure, true, 'native disclosure opens using the keyboard');
  await pressSpaceOn('[data-testid="workspace-tools-toggle"]');
  await waitFor('document.querySelector("[data-testid=\\\"workspace-tools\\\"]")?.open === false',
    3_000, 'Tools & destinations disclosure to close by Space');

  await setViewport(1440, 900, false);
  let layout = await readLayout();
  assert.equal(layout.pageHorizontalOverflow, false, '1440px workbench fits viewport width');
  assert.equal(layout.inspectorHidden, true, 'session inspector starts collapsed');
  assert.ok(layout.sidebarFooterBackground, 'local-first footer has a computed background');
  assert.ok(layout.sidebarFooterLabelColor, 'local-first label has a computed foreground');
  assert.ok(layout.sidebarFooterNoteColor, 'local-first note has a computed foreground');
  assert.ok(
    computedContrastRatio(layout.sidebarFooterLabelColor, layout.sidebarFooterBackground) >= 4.5,
    'local-first label meets 4.5:1 contrast against its actual footer background: '
      + JSON.stringify(layout),
  );
  assert.ok(
    computedContrastRatio(layout.sidebarFooterNoteColor, layout.sidebarFooterBackground) >= 4.5,
    'local-first note meets 4.5:1 contrast against its actual footer background: '
      + JSON.stringify(layout),
  );
  await capture('workbench-desktop-1440x900.png');

  assert.equal(await clickTestId('chat-context-toggle'), true, 'open session inspector');
  await waitFor('document.querySelector("[data-testid=\\\"chat-context-toggle\\\"]")?.getAttribute("aria-expanded") === "true"'
    + ' && document.querySelector("[data-testid=\\\"chat-context-panel\\\"]")?.hidden === false',
  5_000, 'inspector ARIA and visibility to agree');
  layout = await readLayout();
  assert.equal(layout.inspectorExpanded, 'true', 'inspector toggle exposes expanded state');
  assert.equal(layout.inspectorHidden, false, 'inspector is visible when expanded');
  await capture('workbench-desktop-inspector-1440x900.png');

  // Close before switching to the narrow viewport, then exercise the real
  // compact mobile drawer from its initial collapsed state.
  assert.equal(await clickTestId('chat-context-toggle'), true, 'close session inspector');
  await setViewport(390, 844, true);
  let sidebarState = await evalJs('document.querySelector("[data-testid=\\\"sidebar\\\"]")?.classList.contains("collapsed")');
  if (!sidebarState) {
    assert.equal(await clickTestId('sidebar-collapse-toggle'), true, 'collapse phone navigation');
  }
  await waitFor('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "false"',
    3_000, 'phone drawer to collapse');
  layout = await readLayout();
  assert.equal(layout.controlledVisible, false, 'collapsed phone drawer hides the controlled route region');
  assert.equal(layout.drawerExpanded, 'false', 'collapsed phone drawer exposes aria-expanded=false');
  assert.equal(layout.pageHorizontalOverflow, false, '390px workbench has no page-level horizontal overflow');
  assert.equal(layout.composerVisible, true, 'composer remains in the visible phone viewport');
  await capture('workbench-mobile-collapsed-390x844.png');

  assert.equal(await clickTestId('sidebar-collapse-toggle'), true, 'expand phone navigation');
  await waitFor('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "true"'
    + ' && document.getElementById("workspace-sidebar-scroll")?.getClientRects().length > 0',
  3_000, 'expanded phone drawer to reveal controlled routes');
  await waitFor('document.getElementById("workspace-sidebar-scroll")?.scrollTop === 0',
    3_000, 'expanded phone drawer to start at the first primary destination');
  layout = await readLayout();
  assert.equal(layout.controlledVisible, true, 'expanded phone drawer reveals routes');
  assert.equal(layout.drawerExpanded, 'true', 'expanded phone drawer exposes aria-expanded=true');
  assert.equal(layout.primaryCount, 7, 'expanded drawer exposes all seven primary destinations');
  assert.equal(layout.controlledScroll?.scrollTop, 0, 'expanded mobile drawer starts at the first primary destination');
  assert.equal(layout.primaryRowsVisible, true,
    'expanded phone drawer keeps every primary destination inside the visible scroll region: ' + JSON.stringify({
      primaryLabels: layout.primaryLabels,
      primaryGeometry: layout.primaryGeometry,
      controlledScroll: layout.controlledScroll,
      controlledVisible: layout.controlledVisible,
      drawerExpanded: layout.drawerExpanded,
    }));
  await capture('workbench-mobile-drawer-open-390x844.png');

  assert.equal(await clickTestId('sidebar-collapse-toggle'), true, 'collapse phone navigation again');
  await waitFor('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "false"',
    3_000, 'phone drawer to collapse again');
  assert.equal(await clickTestId('chat-context-toggle'), true, 'open inspector on phone');
  await waitFor('document.querySelector("[data-testid=\\\"chat-context-panel\\\"]")?.hidden === false',
    3_000, 'phone inspector to become visible');
  layout = await readLayout();
  assert.equal(layout.pageHorizontalOverflow, false, 'phone inspector does not create page-level horizontal overflow');
  assert.equal(layout.composerVisible, true, 'phone composer remains visible with inspector open');
  assert.equal(layout.inspectorAboveComposer, true, 'phone inspector stops above the composer actions');
  await capture('workbench-mobile-inspector-390x844.png');

  // Capture every primary workspace, not only Chat. This makes the shell
  // acceptance a real seven-route matrix at both target viewport sizes.
  const primaryRouteMatrix = [
    { key: 'chat', selector: '[data-testid="chat-workbench"]', expectsMain: true },
    { key: 'dashboard', selector: '[data-testid="dashboard-view"]', expectsMain: true },
    { key: 'plans', selector: '[data-testid="plan-view"]', expectsMain: true },
    { key: 'computers', selector: '.computers-view', expectsMain: true },
    { key: 'automations', selector: '.automation-workspace', expectsMain: true },
    { key: 'memory', selector: '.memory-workspace', expectsMain: true },
    { key: 'settings', selector: '[data-testid="settings-search"]', expectsMain: true },
  ];

  // Close the inspector so route screenshots compare full content widths.
  assert.equal(await clickTestId('chat-context-toggle'), true, 'close the Chat inspector before route matrix');
  await waitFor('document.querySelector("[data-testid=\\\"chat-context-panel\\\"]")?.hidden === true',
    3_000, 'Chat inspector to close before route matrix');
  await setViewport(1440, 900, false);
  let railCollapsed = await evalJs('document.querySelector("[data-testid=\\\"sidebar\\\"]")?.classList.contains("collapsed")');
  if (railCollapsed) {
    assert.equal(await clickTestId('sidebar-collapse-toggle'), true, 'expand the desktop workspace rail');
  }
  await waitFor('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "true"',
    3_000, 'desktop workspace rail to expand');

  const openPrimaryRoute = async (route) => {
    const navSelector = '[data-nav-key="' + route.key + '"]';
    const clicked = await evalJs('(() => {'
      + 'const button = document.querySelector(' + JSON.stringify(navSelector) + ');'
      + 'if (!button) return false; button.scrollIntoView({ block: "nearest" }); button.click(); return true;'
      + '})()');
    assert.equal(clicked, true, route.key + ' primary route is reachable from persistent navigation');
    await waitFor('document.querySelector(' + JSON.stringify(navSelector) + ')?.getAttribute("aria-current") === "page"',
      8_000, route.key + ' primary route to become active');
    await waitFor('!!document.querySelector(' + JSON.stringify(route.selector) + ')',
      20_000, route.key + ' primary route content to mount');
    if (route.expectsMain) {
      const landmark = await evalJs('(() => {'
        + 'const content = document.querySelector(' + JSON.stringify(route.selector) + ');'
        + 'const main = content?.closest("main");'
        + 'return { tag: main?.tagName ?? null, count: document.querySelectorAll("main").length };'
        + '})()');
      assert.equal(landmark.tag, 'MAIN', route.key + ' route is contained by a semantic main landmark');
      assert.equal(landmark.count, 1, route.key + ' exposes exactly one main landmark: ' + JSON.stringify(landmark));
    }
    if (route.key === 'dashboard') {
      await waitFor('document.querySelectorAll("[data-testid=\\\"dashboard-metric\\\"]").length === 5'
        + ' && document.querySelectorAll("[data-testid=\\\"dashboard-resource\\\"]").length === 4',
        20_000, 'Dashboard operational metrics and resource counters to settle');
      const dashboardDate = await evalJs('(() => {'
        + 'const rendered = document.querySelector(".dashboard-view__date")?.textContent.trim() ?? "";'
        + 'const expected = new Intl.DateTimeFormat("vi", { dateStyle: "full" }).format(new Date());'
        + 'return { rendered, expected, matchesLocale: rendered === expected };'
        + '})()');
      assert.equal(dashboardDate.matchesLocale, true,
        'Dashboard date follows the Vietnamese application locale: ' + JSON.stringify(dashboardDate));
    }
    if (route.key === 'plans') {
      const planLayout = await evalJs('(() => {'
        + 'const grid = document.querySelector(".plan-workspace__create-grid");'
        + 'const sections = [...document.querySelectorAll(".plan-workspace__section")];'
        + 'const back = document.querySelector(".plan-workspace__header > .btn");'
        + 'const backRect = back?.getBoundingClientRect();'
        + 'return { root: document.querySelector(".plan-workspace")?.tagName,'
        + 'gridColumns: grid ? getComputedStyle(grid).gridTemplateColumns.trim().split(" ").filter(Boolean).length : 0,'
        + 'expectedColumns: window.innerWidth > 900 ? 2 : 1,'
        + 'sections: sections.filter(section => section.getBoundingClientRect().width > 0).length,'
        + 'formWidth: document.querySelector(".plan-workspace__form")?.getBoundingClientRect().width ?? 0,'
        + 'backWhiteSpace: back ? getComputedStyle(back).whiteSpace : null,'
        + 'backHeight: backRect?.height ?? 0,'
        + 'backTextFits: !!back && back.scrollWidth <= back.clientWidth + 1 };'
        + '})()');
      assert.equal(planLayout.root, 'MAIN', 'Plans uses a main landmark');
      assert.equal(planLayout.sections >= 2, true, 'Plans shows task-oriented setup sections');
      assert.equal(planLayout.gridColumns, planLayout.expectedColumns,
        'Plans setup sections reflow between desktop and phone');
      assert.equal(planLayout.formWidth > 0, true, 'Plans form remains visible in its section');
      assert.equal(planLayout.backWhiteSpace, 'nowrap', 'Plans back navigation does not allow text wrapping');
      assert.equal(planLayout.backHeight <= 44, true,
        'Plans back navigation stays a single-line control at phone width: ' + JSON.stringify(planLayout));
      assert.equal(planLayout.backTextFits, true,
        'Plans back navigation text fits inside its button at phone width: ' + JSON.stringify(planLayout));
    }
    if (route.key === 'automations') {
      const automationLayout = await evalJs('(() => {'
        + 'const form = document.querySelector("#automations-panel-list");'
        + 'const scope = document.querySelector("#automation-bot");'
        + 'const summary = document.querySelector("[data-testid=\\\"automation-runtime-summary\\\"]");'
        + 'const summaryStats = summary?.querySelectorAll("[data-testid^=\\\"automation-runtime-stat-\\\"]") ?? [];'
        + 'const summaryColumns = summary ? getComputedStyle(summary).gridTemplateColumns.trim().split(" ").filter(Boolean).length : 0;'
        + 'const grid = form && getComputedStyle(form).display === "grid" ? getComputedStyle(form).gridTemplateColumns.trim().split(" ").filter(Boolean).length : 0;'
        + 'return { gridColumns: grid, expectedColumns: window.innerWidth > 760 ? 2 : 1,'
        + 'summaryVisible: !!summary && summary.getBoundingClientRect().width > 0, summaryStats: summaryStats.length, summaryColumns,'
        + 'tablist: !!document.querySelector(".automation-workspace-tabs[role=\\\"tablist\\\"]"),'
        + 'scopeVisible: !!scope && scope.getBoundingClientRect().width > 0,'
        + 'triggerVisible: !!form?.querySelector("#automation-trigger"),'
        + 'actionVisible: !!form?.querySelector("#automation-action"),'
        + 'createVisible: !!form?.querySelector("[data-testid=\\\"automation-create\\\"]"),'
        + 'fields: form?.querySelectorAll(":scope > .field").length ?? 0 };'
        + '})()');
      assert.equal(automationLayout.gridColumns, automationLayout.expectedColumns,
        'Automations trigger editor reflows between desktop and phone: ' + JSON.stringify(automationLayout));
      assert.equal(automationLayout.summaryVisible, true, 'Automations runtime summary remains visible at desktop and phone sizes');
      assert.equal(automationLayout.summaryStats, 3, 'Automations runtime summary exposes enabled, running and history metrics');
      assert.equal(automationLayout.summaryColumns, 3, 'Automations runtime summary keeps three compact columns');
      assert.equal(automationLayout.tablist, true, 'Automations tablist remains available in the workspace');
      assert.equal(automationLayout.scopeVisible, true, 'Automations bot scope remains visible');
      assert.equal(automationLayout.triggerVisible, true, 'Automation trigger control remains visible');
      assert.equal(automationLayout.actionVisible, true, 'Automation action control remains visible');
      assert.equal(automationLayout.createVisible, true, 'Automation create action remains visible');
      assert.ok(automationLayout.fields >= 4, 'Automation editor keeps the key fields mounted');
    }
    if (route.key === 'settings') {
      const settingsLayout = await evalJs('(() => {'
        + 'const root = document.querySelector("[data-testid=settings-workspace]");'
        + 'const tabs = root?.querySelector(".settings-tabs");'
        + 'const search = root?.querySelector("[data-testid=settings-search]");'
        + 'const back = root?.querySelector(".settings-workspace-back");'
        + 'const backRect = back?.getBoundingClientRect();'
        + 'return { rootPresent: !!root,'
        + 'tabCount: tabs?.querySelectorAll("[data-tab]").length ?? 0,'
        + 'selectedTabs: tabs?.querySelectorAll(".settings-tab.active").length ?? 0,'
        + 'tabOverflow: tabs ? getComputedStyle(tabs).overflowX : null,'
        + 'tabWrap: tabs ? getComputedStyle(tabs).flexWrap : null,'
        + 'tabWidth: tabs?.clientWidth ?? 0,'
        + 'searchVisible: !!search && search.getBoundingClientRect().width > 0,'
        + 'searchFits: !!search && search.scrollWidth <= search.clientWidth + 1,'
        + 'backWhiteSpace: back ? getComputedStyle(back).whiteSpace : null,'
        + 'backHeight: backRect?.height ?? 0,'
        + 'backFits: !!back && back.scrollWidth <= back.clientWidth + 1,'
        + 'pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };'
        + '})()');
      assert.equal(settingsLayout.rootPresent, true, 'Settings uses its own configuration-workspace shell');
      assert.equal(settingsLayout.tabCount, 5, 'Settings keeps all five configuration domains');
      assert.equal(settingsLayout.selectedTabs, 1, 'Settings shows exactly one active tab');
      assert.equal(settingsLayout.tabOverflow, 'auto', 'Settings tab rail stays horizontally navigable');
      assert.equal(settingsLayout.tabWrap, 'nowrap', 'Settings tabs remain on one scrollable row on phone');
      assert.ok(settingsLayout.tabWidth > 0, 'Settings tab rail has a visible viewport');
      assert.equal(settingsLayout.searchVisible, true, 'cross-tab settings search remains visible');
      assert.equal(settingsLayout.searchFits, true, 'Settings search fits its container');
      assert.equal(settingsLayout.backWhiteSpace, 'nowrap', 'Settings back action does not wrap');
      assert.equal(settingsLayout.backHeight <= 44, true,
        'Settings back action is a compact single-line control: ' + JSON.stringify(settingsLayout));
      assert.equal(settingsLayout.backFits, true, 'Settings back action fits its own width');
      assert.equal(settingsLayout.pageOverflow, false, 'Settings has no page-level horizontal overflow');
    }
    if (route.key === 'memory') {
      const memoryGroups = [
        { id: 'core', count: 3, defaultTab: 'memories' },
        { id: 'structure', count: 4, defaultTab: 'graph' },
        { id: 'history', count: 3, defaultTab: 'verbatim' },
        { id: 'advanced', count: 4, defaultTab: 'letta' },
      ];
      const initialMemoryLayout = await evalJs('(() => {'
        + 'const groupNav = document.querySelector("[data-testid=memory-group-navigation]");'
        + 'const tabRail = document.querySelector("[data-testid=memory-tabs]");'
        + 'const groups = document.querySelectorAll("[data-testid=memory-group-navigation] button");'
        + 'const tabs = [...document.querySelectorAll("[data-testid=memory-tabs] [role=\\\"tab\\\"]")];'
        + 'const selectedTab = tabs.find(tab => tab.getAttribute("aria-selected") === "true");'
        + 'return { groupNavHeight: groupNav?.getBoundingClientRect().height ?? 0, tabRailHeight: tabRail?.getBoundingClientRect().height ?? 0, selectedTabHeight: selectedTab?.getBoundingClientRect().height ?? 0, groupCount: groups.length, activeGroups: [...groups].filter(button => button.getAttribute("aria-pressed") === "true").length,'
        + 'tabCount: tabs.length, visibleTabCount: tabs.filter(tab => !tab.hidden).length,'
        + 'selectedTabs: tabs.filter(tab => tab.getAttribute("aria-selected") === "true").length,'
        + 'toolbarColumns: getComputedStyle(document.querySelector(".memory-workspace-toolbar")).gridTemplateColumns.trim().split(" ").length };'
        + '})()');
      assert.ok(initialMemoryLayout.groupNavHeight >= 54, 'Memory area selector keeps both touch rows fully visible');
      assert.ok(initialMemoryLayout.tabRailHeight >= 46, 'Memory destination tab rail never flex-shrinks below its controls');
      assert.ok(initialMemoryLayout.selectedTabHeight >= 36, 'selected Memory destination keeps its minimum control height');
      assert.equal(initialMemoryLayout.groupCount, 4, 'Memory groups four areas into a clear navigation rail');
      assert.equal(initialMemoryLayout.activeGroups, 1, 'Memory exposes exactly one active area');
      assert.equal(initialMemoryLayout.tabCount, 14, 'all fourteen existing Memory destinations remain available');
      assert.equal(initialMemoryLayout.visibleTabCount, 3, 'only the active area destinations are visible');
      assert.equal(initialMemoryLayout.selectedTabs, 1, 'Memory retains a single selected destination');
      const viewportWidth = await evalJs('window.innerWidth');
      const phoneViewport = viewportWidth <= 480;
      assert.equal(initialMemoryLayout.toolbarColumns, viewportWidth > 760 ? 4 : 2,
        'Memory scope/search/actions adapt to the current viewport');
      if (phoneViewport) {
        const drawerExpanded = await evalJs('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "true"');
        assert.equal(drawerExpanded, true, 'Memory group phone capture starts with route navigation expanded');
        assert.equal(await clickTestId('sidebar-collapse-toggle'), true, 'collapse the phone drawer before Memory group captures');
        await waitFor('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "false"',
          3_000, 'Memory phone group screenshots use the compact navigation header');
      }
      for (const group of memoryGroups) {
        assert.equal(await clickTestId('memory-group-' + group.id), true, group.id + ' memory area is reachable');
        await waitFor('document.querySelector("[data-testid=\\\"memory-group-' + group.id + '\\\"]")?.getAttribute("aria-pressed") === "true"',
          5_000, group.id + ' memory area to become active');
        const groupState = await evalJs('(() => {'
          + 'const group = document.querySelector("[data-testid=\\\"memory-group-' + group.id + '\\\"]");'
          + 'const rail = document.querySelector("[data-testid=memory-tabs]");'
          + 'const tabs = [...document.querySelectorAll("[data-testid=memory-tabs] [role=\\\"tab\\\"]")];'
          + 'const selected = tabs.find(tab => tab.getAttribute("aria-selected") === "true");'
          + 'const sidebar = document.querySelector("[data-testid=\\\"sidebar\\\"]");'
          + 'const workspace = document.querySelector(".memory-workspace");'
          + 'return { railHeight: rail?.getBoundingClientRect().height ?? 0, selectedHeight: selected?.getBoundingClientRect().height ?? 0, sidebarCollapsed: sidebar?.classList.contains("collapsed") === true, workspaceTop: workspace?.getBoundingClientRect().top ?? -1, pageWidth: document.documentElement.scrollWidth, active: group?.getAttribute("aria-pressed") === "true",'
          + 'visibleTabs: tabs.filter(tab => !tab.hidden).length,'
          + 'selected: selected?.id ?? null,'
          + 'panelLabel: document.querySelector("[role=\\\"tabpanel\\\"]")?.getAttribute("aria-labelledby") ?? null };'
          + '})()');
        if (phoneViewport) {
          assert.equal(groupState.sidebarCollapsed, true, group.id + ' phone screenshot keeps navigation collapsed');
          assert.ok(groupState.workspaceTop <= 64, group.id + ' phone workspace starts immediately below the compact header');
          assert.ok(groupState.pageWidth <= 391, group.id + ' phone screenshot has no page-level horizontal overflow');
        }
        assert.ok(groupState.railHeight >= 46, group.id + ' tab rail remains fully visible at both viewports');
        assert.ok(groupState.selectedHeight >= 36, group.id + ' selected tab keeps its minimum hit height');
        assert.equal(groupState.active, true, group.id + ' area is selected');
        assert.equal(groupState.visibleTabs, group.count, group.id + ' exposes exactly its own destinations');
        assert.equal(groupState.selected, 'memory-tab-' + group.defaultTab, group.id + ' selects its canonical default');
        assert.equal(groupState.panelLabel, groupState.selected, group.id + ' panel is labelled by its selected tab');
        const viewport = await evalJs('window.innerWidth <= 480 ? "390x844" : "1440x900"');
        const suffix = viewport === '390x844' ? 'mobile-390x844' : 'desktop-1440x900';
        await capture('primary-memory-' + group.id + '-' + suffix + '.png');
        memoryGroupEvidence.push({ group: group.id, viewport });
      }
      assert.equal(await clickTestId('memory-group-core'), true, 'restore Memory Core as the default visible area');
      await waitFor('document.querySelector("[data-testid=\\\"memory-tab-memories\\\"]")?.getAttribute("aria-selected") === "true"',
        5_000, 'Memory Core default destination to be restored');
      if (phoneViewport) {
        assert.equal(await clickTestId('sidebar-collapse-toggle'), true, 'restore expanded route navigation for the outer phone route flow');
        await waitFor('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "true"',
          3_000, 'expanded route navigation restored after Memory group captures');
      }
    }
    await sleep(350);
    const geometry = await evalJs('(() => {'
      + 'const route = document.querySelector(' + JSON.stringify(route.selector) + ');'
      + 'const shell = document.querySelector("[data-testid=\\\"app-shell\\\"]");'
      + 'return { active: document.querySelector(' + JSON.stringify(navSelector) + ')?.getAttribute("aria-current") === "page",'
      + 'contentVisible: !!route && route.getBoundingClientRect().width > 0 && route.getBoundingClientRect().height > 0,'
      + 'shellWidth: shell?.getBoundingClientRect().width ?? -1,'
      + 'pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };'
      + '})()');
    assert.equal(geometry.active, true, route.key + ' remains the selected workspace');
    assert.equal(geometry.contentVisible, true, route.key + ' renders visible content: ' + JSON.stringify(geometry));
    assert.equal(geometry.pageOverflow, false, route.key + ' has no page-level horizontal overflow: ' + JSON.stringify(geometry));
    return geometry;
  };

  const routeEvidence = [];
  const memoryGroupEvidence = [];
  for (const route of primaryRouteMatrix) {
    await openPrimaryRoute(route);
    await capture('primary-' + route.key + '-desktop-1440x900.png');
    routeEvidence.push({ route: route.key, viewport: '1440x900' });
  }

  await setViewport(390, 844, true);
  railCollapsed = await evalJs('document.querySelector("[data-testid=\\\"sidebar\\\"]")?.classList.contains("collapsed")');
  if (!railCollapsed) {
    assert.equal(await clickTestId('sidebar-collapse-toggle'), true, 'collapse workspace rail before phone route matrix');
  }
  await waitFor('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "false"',
    3_000, 'phone workspace rail to collapse');
  for (const route of primaryRouteMatrix) {
    assert.equal(await clickTestId('sidebar-collapse-toggle'), true, 'expand phone navigation for ' + route.key);
    await waitFor('document.getElementById("workspace-sidebar-scroll")?.getClientRects().length > 0',
      3_000, 'phone routes to become visible for ' + route.key);
    await openPrimaryRoute(route);
    assert.equal(await clickTestId('sidebar-collapse-toggle'), true, 'collapse phone navigation after ' + route.key);
    await waitFor('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "false"',
      3_000, 'phone navigation to collapse after ' + route.key);
    await sleep(250);
    const mobileGeometry = await evalJs('(() => {'
      + 'const route = document.querySelector(' + JSON.stringify(route.selector) + ');'
      + 'return { contentVisible: !!route && route.getBoundingClientRect().width > 0,'
      + 'pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,'
      + 'composerVisible: !!document.querySelector(".chat-input textarea") && document.querySelector(".chat-input textarea").getBoundingClientRect().height > 0 };'
      + '})()');
    assert.equal(mobileGeometry.contentVisible, true, route.key + ' remains visible after phone navigation collapses');
    assert.equal(mobileGeometry.pageOverflow, false, route.key + ' has no phone page-level horizontal overflow: ' + JSON.stringify(mobileGeometry));
    if (route.key === 'chat') {
      assert.equal(mobileGeometry.composerVisible, true, 'Chat composer remains visible on phone');
    }
    await capture('primary-' + route.key + '-mobile-390x844.png');
    routeEvidence.push({ route: route.key, viewport: '390x844' });
  }

  // Model Picker: verify the actual dialog from both entry points, then
  // exercise its keyboard focus trap and opener restoration in Electron.
  await setViewport(1440, 900, false);
  const pickerRailCollapsed = await evalJs('document.querySelector("[data-testid=\\\"sidebar\\\"]")?.classList.contains("collapsed")');
  if (pickerRailCollapsed) {
    assert.equal(await clickTestId('sidebar-collapse-toggle'), true, 'expand the desktop navigation before opening Model Picker');
    await waitFor('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "true"',
      3_000, 'desktop navigation to expand before Model Picker');
  }
  await openPrimaryRoute({ key: 'chat', selector: '[data-testid="chat-workbench"]', expectsMain: true });

  const chatPickerOpener = await evalJs('(() => { const button = document.querySelector("[data-testid=\\\"chat-model-picker-open\\\"]"); if (!button) return false; button.focus(); return document.activeElement === button; })()');
  assert.equal(chatPickerOpener, true, 'Chat header Model Picker opener is present and focusable');
  assert.equal(await clickTestId('chat-model-picker-open'), true, 'open Model Picker from the Chat header');
  await waitFor('!!document.querySelector("[data-testid=\\\"model-picker-dialog\\\"]")',
    5_000, 'Chat-launched Model Picker dialog to mount');
  await waitFor('document.activeElement === document.querySelector("[data-testid=\\\"model-picker-dialog\\\"]")',
    5_000, 'Model Picker to receive initial focus after conditional mount');
  await waitFor('!!document.querySelector("[data-testid=\\\"model-picker-redetect\\\"]")',
    5_000, 'Model Picker controls to mount after provider-rail loading');

  // Keep focus on a real picker control while a main-process bot change refreshes
  // the renderer's bots array. The picker must not steal focus on that rerender.
  const mutationTargetFocused = await evalJs('(() => {'
    + 'const cancel = document.querySelector("[data-testid=\\\"model-picker-cancel\\\"]");'
    + 'if (!cancel) return false; cancel.focus(); return document.activeElement === cancel;'
    + '})()');
  assert.equal(mutationTargetFocused, true, 'Cancel can hold focus during a bot-list refresh');
  const createdBotId = await evalJs('(async () => {'
    + 'const bots = await window.openBot.listBots();'
    + 'const template = bots[0];'
    + 'if (!template) throw new Error("Expected the isolated workbench sample bot");'
    + 'const created = await window.openBot.createBot({ name: "Focus mutation regression",'
    + 'providerId: template.providerId, model: template.model, workspaceDir: template.workspaceDir });'
    + 'return created.id;'
    + '})()');
  assert.equal(typeof createdBotId, 'string', 'the main process created a second bot');
  await waitFor('[...document.querySelectorAll("[data-testid=\\\"bot-row\\\"]")]'
    + '.some((row) => row.textContent?.includes("Focus mutation regression"))',
    5_000, 'bots:changed refreshes the sidebar with the new bot');
  assert.equal(await evalJs('document.activeElement === document.querySelector("[data-testid=\\\"model-picker-cancel\\\"]")'),
    true, 'a bots-array refresh while the Model Picker is open preserves focus on Cancel');

  // The regression assertion deliberately leaves focus on Cancel; restore the
  // dialog so the pre-existing desktop geometry and Tab-wrap checks begin from
  // their documented dialog-focus precondition.
  await evalJs('document.querySelector("[data-testid=\\\"model-picker-dialog\\\"]")?.focus()');
  assert.equal(await evalJs('document.activeElement === document.querySelector("[data-testid=\\\"model-picker-dialog\\\"]")'),
    true, 'the dialog can be focused before the Tab-wrap checks');

  const pickerDesktop = await evalJs('(() => {'
    + 'const dialog = document.querySelector("[data-testid=\\\"model-picker-dialog\\\"]");'
    + 'const rect = dialog?.getBoundingClientRect();'
    + 'const focusable = [...(dialog?.querySelectorAll("a[href]:not([tabindex=\\\"-1\\\"]), button:not([disabled]), input:not([disabled]):not([type=\\\"hidden\\\"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex=\\\"-1\\\"])") ?? [])]'
    + '.filter((element) => element.tabIndex >= 0 && !element.matches(":disabled, [hidden], [aria-disabled=\\\"true\\\"]") && element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible");'
    + 'return { role: dialog?.getAttribute("role") ?? null, modal: dialog?.getAttribute("aria-modal") ?? null,'
    + 'label: dialog?.getAttribute("aria-labelledby") ?? null, title: dialog?.querySelector("h2")?.textContent.trim() ?? "",'
    + 'left: rect?.left ?? -1, right: rect?.right ?? -1, top: rect?.top ?? -1, bottom: rect?.bottom ?? -1,'
    + 'width: rect?.width ?? 0, height: rect?.height ?? 0, focusableCount: focusable.length,'
    + 'first: focusable[0]?.getAttribute("data-testid") ?? focusable[0]?.tagName ?? null,'
    + 'last: focusable.at(-1)?.getAttribute("data-testid") ?? focusable.at(-1)?.tagName ?? null };'
    + '})()');
  assert.equal(pickerDesktop.role, 'dialog', 'Model Picker exposes a dialog role');
  assert.equal(pickerDesktop.modal, 'true', 'Model Picker exposes aria-modal=true');
  assert.ok(pickerDesktop.label, 'Model Picker dialog has an accessible title reference');
  assert.ok(pickerDesktop.title.length > 0, 'Model Picker renders its visible title');
  assert.ok(pickerDesktop.focusableCount >= 2, 'Model Picker contains keyboard-reachable controls: ' + JSON.stringify(pickerDesktop));
  assert.ok(pickerDesktop.left >= 0 && pickerDesktop.right <= 1441 && pickerDesktop.top >= 0 && pickerDesktop.bottom <= 901,
    'desktop Model Picker stays inside 1440x900 viewport: ' + JSON.stringify(pickerDesktop));
  assert.equal(await evalJs('document.activeElement === document.querySelector("[data-testid=\\\"model-picker-dialog\\\"]")'),
    true, 'initial focus remains on the Model Picker dialog');

  const pickerTab = async (shift = false) => {
    const modifiers = shift ? 8 : 0;
    await cdp.cdpCall('Input.dispatchKeyEvent', {
      type: 'keyDown', key: 'Tab', code: 'Tab', modifiers,
      windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9,
    });
    await cdp.cdpCall('Input.dispatchKeyEvent', {
      type: 'keyUp', key: 'Tab', code: 'Tab', modifiers,
      windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9,
    });
  };
  const pickerFocusQuery = '(() => {'
    + 'const dialog = document.querySelector("[data-testid=\\\"model-picker-dialog\\\"]");'
    + 'const items = [...(dialog?.querySelectorAll("a[href]:not([tabindex=\\\"-1\\\"]), button:not([disabled]), input:not([disabled]):not([type=\\\"hidden\\\"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex=\\\"-1\\\"])") ?? [])]'
    + '.filter((element) => element.tabIndex >= 0 && !element.matches(":disabled, [hidden], [aria-disabled=\\\"true\\\"]") && element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible");'
    + 'return { first: items[0] ?? null, last: items.at(-1) ?? null }; })()';
  await pickerTab(false);
  await waitFor('(() => { const items = ' + pickerFocusQuery + '; return document.activeElement === items.first; })()',
    3_000, 'Tab from the dialog to wrap to its first focusable control');
  await pickerTab(true);
  await waitFor('(() => { const items = ' + pickerFocusQuery + '; return document.activeElement === items.last; })()',
    3_000, 'Shift+Tab from the first control to wrap to the last focusable control');
  await pickerTab(false);
  await waitFor('(() => { const items = ' + pickerFocusQuery + '; return document.activeElement === items.first; })()',
    3_000, 'Tab from the last control to wrap to the first focusable control');

  await evalJs('document.querySelector("[data-testid=\\\"model-picker-dialog\\\"]")?.focus()');
  await capture('model-picker-chat-desktop-1440x900.png');
  await setViewport(390, 844, true);
  const pickerMobile = await evalJs('(() => {'
    + 'const dialog = document.querySelector("[data-testid=\\\"model-picker-dialog\\\"]");'
    + 'const rect = dialog?.getBoundingClientRect();'
    + 'return { visible: !!dialog && rect.width > 0 && rect.height > 0,'
    + 'left: rect?.left ?? -1, right: rect?.right ?? -1, top: rect?.top ?? -1, bottom: rect?.bottom ?? -1,'
    + 'pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,'
    + 'cancelVisible: !!document.querySelector("[data-testid=\\\"model-picker-cancel\\\"]") && document.querySelector("[data-testid=\\\"model-picker-cancel\\\"]").getClientRects().length > 0 };'
    + '})()');
  assert.equal(pickerMobile.visible, true, 'Model Picker remains visible on 390x844');
  assert.ok(pickerMobile.left >= 0 && pickerMobile.right <= 391 && pickerMobile.top >= 0 && pickerMobile.bottom <= 845,
    'mobile Model Picker remains within viewport bounds: ' + JSON.stringify(pickerMobile));
  assert.equal(pickerMobile.pageOverflow, false, 'mobile Model Picker does not create page-level horizontal overflow');
  assert.equal(pickerMobile.cancelVisible, true, 'mobile Model Picker keeps Cancel reachable');
  await evalJs('document.querySelector("[data-testid=\\\"model-picker-dialog\\\"]")?.focus()');
  await capture('model-picker-chat-mobile-390x844.png');

  assert.equal(await clickTestId('model-picker-cancel'), true, 'close Chat-launched Model Picker with Cancel');
  await waitFor('!document.querySelector("[data-testid=\\\"model-picker-dialog\\\"]")',
    5_000, 'Chat-launched Model Picker to unmount after Cancel');
  await waitFor('document.activeElement === document.querySelector("[data-testid=\\\"chat-model-picker-open\\\"]")',
    5_000, 'focus to return to the exact Chat header opener after Cancel');

  // Exercise the replacement-opener fallback in real Electron. Capture the real
  // Chat trigger, detach that exact node while the modal is open, and leave a
  // visible replacement with the stable test id in its place.
  const replacementOpenerReady = await evalJs("(() => { const opener = document.querySelector('[data-testid=chat-model-picker-open]'); if (!opener) return false; opener.focus(); return document.activeElement === opener; })()");
  assert.equal(replacementOpenerReady, true, 'the actual Chat opener is focused before the replacement regression');
  assert.equal(await clickTestId('chat-model-picker-open'), true, 'open Model Picker for the replacement-opener regression');
  await waitFor("!!document.querySelector('[data-testid=model-picker-dialog]')",
    5_000, 'replacement-opener Model Picker dialog to mount');
  const replacementOpener = await evalJs("(() => { const original = document.querySelector('[data-testid=chat-model-picker-open]'); if (!original) return null; const replacement = original.cloneNode(true); replacement.setAttribute('data-focus-replacement', 'true'); original.replaceWith(replacement); window.__modelPickerReplacementOpener = replacement; return { originalConnected: original.isConnected, replacementConnected: replacement.isConnected, testId: replacement.dataset.testid }; })()");
  assert.equal(replacementOpener?.originalConnected, false, 'the captured Chat opener is detached while Model Picker is open');
  assert.equal(replacementOpener?.replacementConnected, true, 'a live replacement Chat opener is mounted');
  assert.equal(replacementOpener?.testId, 'chat-model-picker-open', 'the replacement exposes the actual Chat opener identity');
  assert.equal(await clickTestId('model-picker-cancel'), true, 'close Model Picker after replacing its original opener');
  await waitFor("!document.querySelector('[data-testid=model-picker-dialog]')",
    5_000, 'replacement-opener Model Picker dialog to unmount');
  await waitFor('window.__modelPickerReplacementOpener === document.activeElement',
    5_000, 'focus to return to the live replacement Chat trigger rather than the workspace fallback');

  await setViewport(1440, 900, false);
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'k', code: 'KeyK', modifiers: 2,
    windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75,
  });
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'k', code: 'KeyK', modifiers: 2,
    windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75,
  });
  await waitFor('!!document.querySelector("[data-testid=\\\"command-palette\\\"]")'
    + ' && document.activeElement === document.querySelector("[data-testid=\\\"command-palette-input\\\"]")',
    5_000, 'Ctrl+K Command Palette to open with its input focused');
  const paletteActionFocus = await evalJs('(() => { const button = document.querySelector("[data-testid=\\\"command-palette-switch-model\\\"]"); if (!button) return false; button.focus(); return document.activeElement === button; })()');
  assert.equal(paletteActionFocus, true, 'Command Palette switch-model action is rendered and focusable');
  assert.equal(await clickTestId('command-palette-switch-model'), true, 'launch Model Picker from Command Palette');
  await waitFor('!document.querySelector("[data-testid=\\\"command-palette\\\"]")'
    + ' && !!document.querySelector("[data-testid=\\\"model-picker-dialog\\\"]")',
    5_000, 'Command Palette action to replace the palette with Model Picker');
  await waitFor('document.activeElement === document.querySelector("[data-testid=\\\"model-picker-dialog\\\"]")',
    5_000, 'Command Palette-launched Model Picker to receive initial focus');
  await capture('model-picker-palette-desktop-1440x900.png');
  assert.equal(await clickTestId('model-picker-cancel'), true, 'close Command Palette-launched Model Picker');
  await waitFor('!document.querySelector("[data-testid=\\\"model-picker-dialog\\\"]")',
    5_000, 'Command Palette-launched Model Picker to unmount');
  await waitFor('document.activeElement === document.querySelector("[data-testid=\\\"workspace-new-agent\\\"]")',
    5_000, 'focus to use the stable workbench fallback when the palette opener is unmounted');

  const modelPickerEvidence = [
    { entryPoint: 'Chat header', viewport: '1440x900', initialFocus: true, tabCycle: true, restoredOpener: true },
    { entryPoint: 'Chat header', viewport: '390x844', contained: true, noHorizontalOverflow: true },
    { entryPoint: 'Command Palette', viewport: '1440x900', initialFocus: true, restoredFallback: true },
  ];

  const manifest = {
    runtime: 'real Electron / Chromium DevTools Protocol',
    fixture: 'fresh isolated user-data profile with onboarding sample agent',
    viewport: { desktop: '1440x900', phone: '390x844' },
    interactions: [
      'all seven primary routes opened through persistent navigation at desktop and phone sizes',
      'each route checked for a visible content root and page-level horizontal overflow',
      'phone navigation expanded to select a route and collapsed before route screenshot capture',
      'native Tools & Destinations disclosure opened and closed with Space',
      'session inspector expanded and collapsed with its actual button',
      'mobile navigation collapsed and expanded with aria-expanded checked against visibility',
      'Memory group phone screenshots are captured with the drawer collapsed and workspace at the compact-header edge',
      'composer visibility and page-level horizontal overflow checked on phone',
    ],
    primaryRouteEvidence: routeEvidence,
    memoryGroupEvidence,
    modelPickerEvidence,
    screenshots: [
      'primary-memory-core-desktop-1440x900.png',
      'primary-memory-structure-desktop-1440x900.png',
      'primary-memory-history-desktop-1440x900.png',
      'primary-memory-advanced-desktop-1440x900.png',
      'primary-memory-core-mobile-390x844.png',
      'primary-memory-structure-mobile-390x844.png',
      'primary-memory-history-mobile-390x844.png',
      'primary-memory-advanced-mobile-390x844.png',
      'workbench-manual-light-1440x900.png',
      'workbench-desktop-1440x900.png',
      'workbench-desktop-inspector-1440x900.png',
      'workbench-mobile-collapsed-390x844.png',
      'workbench-mobile-drawer-open-390x844.png',
      'workbench-mobile-inspector-390x844.png',
      'model-picker-chat-desktop-1440x900.png',
      'model-picker-chat-mobile-390x844.png',
      'model-picker-palette-desktop-1440x900.png',
    ],
  };
  const directory = path.join(REPO, 'artifacts', 'ui-acceptance', 'workbench-main');
  fs.writeFileSync(path.join(directory, 'workbench-main.json'), JSON.stringify(manifest, null, 2) + '\n');
  assert.ok(fs.statSync(path.join(directory, 'workbench-main.json')).size > 500,
    'review manifest records actual viewport and interaction evidence');
});
