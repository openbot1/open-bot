/**
 * Real Electron renderer smoke for the operational Dashboard.
 *
 * Verifies the production app route (not a component-only harness):
 * first-run sample bot -> sidebar Dashboard -> responsive KPI grid ->
 * keyboard activation of the Memory KPI navigation action.
 *
 * Uses Chromium's OS-assigned DevToolsActivePort from an isolated profile.
 * Skips the renderer portion when no DISPLAY is available.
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
const profileRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-dashboard-smoke-'));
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
      // Renderer may be navigating or processing IPC; continue until deadline.
    }
    await sleep(300);
  }
  throw new Error('timed out waiting for ' + label + '; last value: ' + JSON.stringify(last));
}

async function attachCdp() {
  const portDeadline = Date.now() + CDP_DEADLINE_MS;
  let port = null;
  while (Date.now() < portDeadline) {
    port = readDevToolsPort(userDataDir);
    if (port !== null) break;
    await sleep(250);
  }
  assert.ok(port, 'DevToolsActivePort did not appear within ' + (CDP_DEADLINE_MS / 1000) + 's');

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
      // Chromium has the profile file but the target endpoint is not ready yet.
    }
    await sleep(300);
  }
  assert.ok(pageUrl, 'Electron index.html page target did not appear');
  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('Dashboard CDP websocket failed')), { once: true });
  });
  cdp = createCdpHarness((message) => ws.send(message), { evaluateTimeoutMs: JS_TIMEOUT_MS });
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1000));
      return;
    }
    cdp.handleMessage(message);
  });
  await cdp.cdpCall('Runtime.enable');
  await cdp.waitFor('document.getElementById("root")?.children.length > 0', 30_000, 'React root to mount');
}

async function launchApp() {
  child = spawn(
    ELECTRON,
    ['.', '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + userDataDir],
    {
      cwd: APP_DIR,
      env: {
        ...process.env,
        XDG_CONFIG_HOME: xdgDir,
        ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      },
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

async function pressKey(key, code, windowsVirtualKeyCode, textValue) {
  const event = { key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode };
  // keyDown carries the control text so Chromium synthesizes keypress before keyUp.
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    ...event,
    type: 'keyDown',
    text: textValue,
    unmodifiedText: textValue,
  });
  await cdp.cdpCall('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
}

async function captureVisualEvidence(fileName) {
  if (process.env.UI_VISUAL_EVIDENCE !== '1') return;
  await cdp.cdpCall('Page.enable');
  const result = await cdp.cdpCall('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  assert.ok(result?.data, 'Chromium must return PNG screenshot bytes for ' + fileName);
  const directory = path.join(REPO, 'artifacts', 'ui-acceptance');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, fileName), Buffer.from(result.data, 'base64'));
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
  assert.equal(pageExceptions.length, 0, 'Dashboard renderer threw: ' + pageExceptions.slice(0, 3).join('\n'));
});

test('real Electron Dashboard renders the local runtime console and keyboard-opens Memory', { skip: !hasDisplay }, async () => {
  await waitFor('!!document.querySelector(".onboarding")', 30_000, 'first-run onboarding');
  assert.equal(
    await evalJs('(() => { const button = document.querySelector(".onboarding .row button.btn"); if (!button || button.disabled) return false; button.click(); return true; })()'),
    true,
    'create sample bot from onboarding',
  );
  await waitFor('!document.querySelector(".onboarding") && !!document.querySelector(".chat-input textarea")', 30_000, 'chat after sample bot creation');

  assert.equal(await clickTestId('workspace-tools-toggle'), true, 'open sidebar navigation');
  await waitFor('!!document.querySelector("[data-testid=\\\"workspace-nav-scroll\\\"]")', 10_000, 'sidebar navigation menu');
  assert.equal(
    await evalJs('(() => { const item = document.querySelector("[data-nav-key=\\\"dashboard\\\"]"); if (!item) return false; item.click(); return true; })()'),
    true,
    'open Dashboard from the sidebar',
  );
  await waitFor(
    'document.querySelectorAll("[data-testid=\\\"dashboard-metric\\\"]").length === 5'
      + ' && document.querySelectorAll("[data-testid=\\\"dashboard-resource\\\"]").length === 4',
    30_000,
    'five operational metrics and four resource counters',
  );

  assert.equal(await evalJs('!!document.querySelector(".dashboard-view__live-status[role=status][aria-live=polite][aria-atomic=true]")'), true, 'persistent dashboard live region is mounted');
  await evalJs('window.__dashboardLiveRegion = document.querySelector(".dashboard-view__live-status"); true');
  assert.equal(await clickTestId('dashboard-refresh'), true, 'refresh dashboard from the header');
  await waitFor('!document.querySelector("[data-testid=dashboard-refresh]")?.disabled && document.querySelector(".dashboard-view__live-status")?.textContent.includes("Đã cập nhật bảng điều khiển")', 15_000, 'dashboard refresh to finish');
  assert.equal(await evalJs('window.__dashboardLiveRegion === document.querySelector(".dashboard-view__live-status")'), true, 'the same live region remains mounted through refresh');
  assert.equal(await evalJs('document.querySelectorAll("[data-testid=dashboard-metric]").length'), 5, 'metrics remain rendered after refresh');

  const semantics = await evalJs('(() => {'
    + 'const metrics = [...document.querySelectorAll("[data-testid=\\\"dashboard-metric\\\"]")];'
    + 'const resources = [...document.querySelectorAll("[data-testid=\\\"dashboard-resource\\\"]")];'
    + 'const actions = resources.filter((item) => item.tagName === "BUTTON");'
    + 'return { metrics: metrics.length, metricValuesNamed: metrics.every((item) => !!item.querySelector("strong") && !!item.querySelector("span")),'
    + 'resources: resources.length, actionButtons: actions.length,'
    + 'allActionsNamed: actions.every((item) => item.getAttribute("aria-label") && item.dataset.resource),'
    + 'staticResourcesAreDivs: resources.filter((item) => item.tagName !== "BUTTON").every((item) => item.tagName === "DIV"),'
    + 'legacyKpiCards: document.querySelectorAll(".dashboard-card").length,'
    + 'toolPanel: !!document.querySelector(".dashboard-operations-section--tools"),'
    + 'agentPanel: !!document.querySelector(".dashboard-operations-section--agents") };'
    + '})()');
  assert.deepEqual(semantics, {
    metrics: 5,
    metricValuesNamed: true,
    resources: 4,
    actionButtons: 3,
    allActionsNamed: true,
    staticResourcesAreDivs: true,
    legacyKpiCards: 0,
    toolPanel: true,
    agentPanel: true,
  }, 'operational console exposes honest metrics, action semantics and distinct tool/agent workspaces');

  if (process.env.UI_VISUAL_EVIDENCE === '1') {
    await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await captureVisualEvidence('dashboard-operational-desktop.png');
  }

  await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  // The app normally starts with a compact sidebar below 760px. This
  // test emulates a resize after startup, so apply the same user action
  // before measuring the narrow workspace rather than leaving 260px open.
  assert.equal(
    await evalJs('(() => { const sidebar = document.querySelector("[data-testid=\\\"sidebar\\\"]");'
      + 'const toggle = document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]");'
      + 'if (!sidebar || !toggle) return false; if (!sidebar.classList.contains("collapsed")) toggle.click(); return true; })()'),
    true,
    'compact the sidebar for the narrow viewport',
  );
  await waitFor('document.querySelector("[data-testid=\\\"sidebar\\\"]")?.classList.contains("collapsed")', 5_000, 'compact sidebar state');

  const collapsedThreadButton = await evalJs('(() => {'
    + 'const sidebar = document.querySelector("[data-testid=\\\"sidebar\\\"]");'
    + 'const button = document.querySelector("[data-testid=\\\"thread-new\\\"]");'
    + 'if (!sidebar || !button) return null;'
    + 'return { text: button.textContent.trim(), label: button.getAttribute("aria-label"), title: button.title,'
    + ' buttonFits: button.scrollWidth <= button.clientWidth,'
    + ' withinSidebar: button.getBoundingClientRect().width <= sidebar.clientWidth };'
    + '})()');
  assert.ok(collapsedThreadButton, 'collapsed sidebar keeps the new-thread action mounted');
  assert.equal(collapsedThreadButton.text, '+', 'collapsed new-thread action uses an icon-only label');
  assert.ok(collapsedThreadButton.label, 'collapsed new-thread action retains its accessible name');
  assert.ok(collapsedThreadButton.title, 'collapsed new-thread action retains its tooltip');
  assert.equal(collapsedThreadButton.buttonFits, true, 'collapsed new-thread action does not wrap or overflow');
  assert.equal(collapsedThreadButton.withinSidebar, true, 'collapsed new-thread action fits inside the icon rail');

  const layout = await evalJs('(() => {'
    + 'const metrics = document.querySelector(".dashboard-primary-metrics");'
    + 'const resources = document.querySelector(".dashboard-resource-rail");'
    + 'const root = document.querySelector("[data-testid=\\\"dashboard-view\\\"]");'
    + 'if (!metrics || !resources || !root) return null;'
    + 'return { metricColumns: getComputedStyle(metrics).gridTemplateColumns.trim().split(/\\s+/).length,'
    + 'resourceColumns: getComputedStyle(resources).gridTemplateColumns.trim().split(/\\s+/).length,'
    + 'metricsFit: metrics.scrollWidth <= metrics.clientWidth,'
    + 'resourcesFit: resources.scrollWidth <= resources.clientWidth,'
    + 'rootOverflow: root.scrollWidth > root.clientWidth };'
    + '})()');
  assert.ok(layout && layout.metricColumns === 2, '390px metrics use two columns: ' + JSON.stringify(layout));
  assert.equal(layout.resourceColumns, 2, '390px resources use two columns: ' + JSON.stringify(layout));
  assert.equal(layout.metricsFit, true, 'primary metrics fit the phone rail: ' + JSON.stringify(layout));
  assert.equal(layout.resourcesFit, true, 'resource counters fit the phone rail: ' + JSON.stringify(layout));
  assert.equal(layout.rootOverflow, false, 'Dashboard has no page-level horizontal overflow at 390px: ' + JSON.stringify(layout));
  await captureVisualEvidence('dashboard-operational-mobile-390.png');

  // Memory is the first resource action. Use native keyboard activation
  // so the accessible action contract is verified in the real renderer.
  assert.equal(await cdp.ensureFocus(), true, 'Electron page receives OS focus before keyboard input');
  assert.equal(
    await evalJs('(() => { const button = document.querySelector("button.dashboard-resource--action[data-resource=\\\"memory\\\"]"); if (!button) return false; button.focus(); return document.activeElement === button; })()'),
    true,
    'Memory resource action receives keyboard focus',
  );
  await evalJs('(() => {'
    + 'window.__dashboardKeyboardTrace = [];'
    + 'for (const type of ["keydown", "keypress", "keyup", "click"]) {'
    + 'document.addEventListener(type, (event) => {'
    + 'const action = event.target?.closest?.(".dashboard-resource--action");'
    + 'if (action) window.__dashboardKeyboardTrace.push({ type, key: event.key, code: event.code, tag: event.target.tagName, defaultPrevented: event.defaultPrevented });'
    + '}, true);'
    + '}'
    + 'return true;'
    + '})()');
  await pressKey('Enter', 'Enter', 13, '\r');
  try {
    await waitFor('!!document.querySelector("[data-testid=\\\"memory-tabs\\\"]")', 15_000, 'Memory route after keyboard activation');
  } catch (error) {
    const trace = await evalJs('window.__dashboardKeyboardTrace ?? []');
    throw new Error(error.message + '; keyboard event trace: ' + JSON.stringify(trace));
  }
});
