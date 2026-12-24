/**
 * Before/after visual evidence from two real Electron builds.
 *
 * The workflow runs this same harness against the PR base checkout and the
 * PR head checkout. Both captures use a fresh sample-bot profile and the
 * same route/viewports, so reviewers can inspect the actual UI change rather
 * than a mock or hand-authored image.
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

const HARNESS_REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP_REPO = path.resolve(process.env.APP_REPO_DIR || HARNESS_REPO);
const APP_DIR = path.join(APP_REPO, 'apps', 'desktop');
const ELECTRON = path.join(APP_REPO, 'node_modules', 'electron', 'dist', 'electron');
const ROUTE = process.env.UI_EVIDENCE_ROUTE;
const PREFIX = process.env.UI_EVIDENCE_PREFIX;
const hasDisplay = Boolean(process.env.DISPLAY);
const JS_TIMEOUT_MS = 15_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const profileRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-ui-before-after-'));
const userDataDir = path.join(profileRoot, 'profile');
const xdgDir = path.join(profileRoot, 'xdg');
fs.mkdirSync(userDataDir, { recursive: true });
fs.mkdirSync(xdgDir, { recursive: true });

let child = null;
let ws = null;
let cdp = null;
const pageExceptions = [];

const configuredEvidence = Boolean(
  ['computers', 'dashboard'].includes(ROUTE)
  && /^(computers|dashboard)-(before|after)$/.test(PREFIX || '')
  && process.env.UI_EVIDENCE_REF,
);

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
      // Electron may still be navigating or servicing the host probe.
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
      // Wait until Chromium publishes the page target.
    }
    await sleep(300);
  }
  assert.ok(pageUrl, 'Electron index.html page target did not appear');

  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('before/after visual CDP websocket failed')), { once: true });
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
  assert.ok(fs.existsSync(ELECTRON), 'Electron binary missing at ' + ELECTRON);
  child = spawn(ELECTRON, ['.', '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + userDataDir], {
    cwd: APP_DIR,
    env: { ...process.env, XDG_CONFIG_HOME: xdgDir, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => {});
  await attachCdp();
}

async function clickTestId(testId) {
  const selector = JSON.stringify('[data-testid="' + testId + '"]');
  return evalJs('(() => { const element = document.querySelector(' + selector
    + '); if (!element || element.disabled) return false; element.click(); return true; })()');
}

async function openRoute() {
  await waitFor('!!document.querySelector(".onboarding")', 30_000, 'first-run onboarding');
  assert.equal(await evalJs('(() => { const b = document.querySelector(".onboarding .row button.btn"); if (!b || b.disabled) return false; b.click(); return true; })()'),
    true, 'create sample bot in an isolated profile');
  await waitFor('!document.querySelector(".onboarding") && !!document.querySelector(".chat-input textarea")',
    30_000, 'chat after sample-bot creation');

  // The baseline is the PR's actual base checkout. For #679 this is
  // main's legacy sidebar; for a stacked child such as #682 it is already
  // the replacement workbench. Select the navigation contract by inspecting
  // the rendered DOM rather than assuming every "-before" image is legacy.
  const baselineCapture = PREFIX.endsWith('-before');
  const hasWorkspaceShell = !!await evalJs('!!document.querySelector(".workspace-sidebar")');
  const useLegacyNavigation = baselineCapture && !hasWorkspaceShell;
  let navRoot;
  if (useLegacyNavigation) {
    assert.equal(await clickTestId('sidebar-nav-menu'), true, 'open legacy baseline navigation');
    await waitFor(
      '!!document.querySelector("[data-testid=\\\"sidebar-nav-dropdown\\\"]")',
      10_000,
      'legacy baseline navigation dropdown',
    );
    navRoot = '[data-testid="sidebar-nav-dropdown"]';
  } else {
    assert.equal(await clickTestId('workspace-tools-toggle'), true, 'open Tools & destinations');
    await waitFor(
      'document.querySelector("[data-testid=\\\"workspace-tools\\\"]")?.open === true',
      10_000,
      'native Tools & destinations disclosure',
    );
    navRoot = '[data-testid="workspace-nav-scroll"]';
  }
  assert.equal(
    await evalJs('(() => { const item = document.querySelector(' + JSON.stringify(navRoot + ' [data-nav-key="' + ROUTE + '"]') + '); if (!item) return false; item.click(); return true; })()'),
    true,
    'navigate to ' + ROUTE,
  );
  if (ROUTE === 'dashboard') {
    await waitFor('!!document.querySelector("[data-testid=\\\"dashboard-view\\\"]")', 30_000, 'Dashboard route');
  } else {
    await waitFor('!!document.querySelector("h2") && !document.querySelector(".onboarding")', 30_000, 'Computers route heading');
    await waitFor('document.querySelectorAll("p").length >= 5', 30_000, 'Computers host probe content');
  }
  await sleep(1_500);
}

async function capture(fileName, width, height, mobile) {
  // The paired before/after workflow runs two cold Electron builds on a
  // loaded runner. Viewport emulation can exceed cdp.cdpCall's 5s default
  // even when Chromium is healthy; give this layout transition 20s.
  await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile,
  }, 20_000);
  await sleep(500);
  if (mobile) {
    await evalJs('(() => { const sidebar = document.querySelector("[data-testid=\\\"sidebar\\\"]"); const toggle = document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]"); if (sidebar && toggle && !sidebar.classList.contains("collapsed")) toggle.click(); return true; })()');
    await sleep(500);
  }
  await cdp.cdpCall('Page.enable');
  const result = await cdp.cdpCall('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, 20_000);
  assert.ok(result?.data, 'Chromium screenshot bytes must exist for ' + fileName);

  // The replacement workbench starts with a genuinely collapsed mobile drawer.
  // Verify the ARIA state matches visibility, then exercise open/close before
  // leaving the captured viewport. The legacy main-before shell is unaffected.
  if (mobile) {
    const hasWorkbenchDrawer = await evalJs('!!document.querySelector(".workspace-sidebar")');
    if (hasWorkbenchDrawer) {
      assert.equal(await evalJs('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded")'), 'false', 'collapsed mobile drawer announces collapsed state');
      assert.equal(await evalJs('document.getElementById("workspace-sidebar-scroll")?.getClientRects().length > 0'), false, 'collapsed mobile drawer does not consume viewport space');
      await evalJs('(() => { document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.click(); return true; })()');
      await waitFor('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "true"', 3_000, 'mobile drawer to expand');
      assert.equal(await evalJs('document.getElementById("workspace-sidebar-scroll")?.getClientRects().length > 0'), true, 'expanded mobile drawer reveals the controlled routes');
      assert.ok(await evalJs('document.querySelectorAll(".workspace-primary-nav .workspace-nav-row").length >= 7'), 'expanded mobile drawer exposes all primary routes');
      await evalJs('(() => { document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.click(); return true; })()');
      await waitFor('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "false"', 3_000, 'mobile drawer to collapse');
      assert.equal(await evalJs('document.getElementById("workspace-sidebar-scroll")?.getClientRects().length > 0'), false, 'collapsed mobile drawer hides the controlled routes again');
    }
  }

  const outputDir = path.join(HARNESS_REPO, 'artifacts', 'ui-acceptance', 'before-after');
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, fileName), Buffer.from(result.data, 'base64'));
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
  const stopped = await Promise.race([exited.then(() => true), sleep(5_000).then(() => false)]);
  if (!stopped && proc.exitCode === null && proc.signalCode === null) {
    proc.kill('SIGKILL');
    await Promise.race([exited, sleep(2_000)]);
  }
}

test.before(async () => {
  if (!hasDisplay || !configuredEvidence) return;
  await launchApp();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(profileRoot, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, 'renderer exceptions: ' + pageExceptions.slice(0, 3).join('\n'));
});

test('real Electron before/after ' + ROUTE + ' screenshots at 1440x900 and 390x844', { skip: !hasDisplay || !configuredEvidence }, async () => {
  await openRoute();
  const desktop = PREFIX + '-desktop-1440x900.png';
  const mobile = PREFIX + '-mobile-390x844.png';
  await capture(desktop, 1440, 900, false);
  await capture(mobile, 390, 844, true);

  const outputDir = path.join(HARNESS_REPO, 'artifacts', 'ui-acceptance', 'before-after');
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, PREFIX + '.json'), JSON.stringify({
    route: ROUTE,
    revision: process.env.UI_EVIDENCE_REF,
    stage: PREFIX.endsWith('-before') ? 'before' : 'after',
    viewport: { desktop: '1440x900', mobile: '390x844' },
    screenshots: [desktop, mobile],
    runtime: 'real Electron renderer via Chromium DevTools Protocol',
    fixture: 'fresh isolated profile with one sample bot',
  }, null, 2) + '\n');
  assert.ok(fs.statSync(path.join(outputDir, desktop)).size > 1_000, 'desktop screenshot must be non-empty');
  assert.ok(fs.statSync(path.join(outputDir, mobile)).size > 1_000, 'mobile screenshot must be non-empty');
});
