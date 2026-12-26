/**
 * Exact-head real Electron acceptance for the Harbor Eval + Agent Profiles UI.
 * Captures desktop/phone PNGs, a Chromium AX summary, and a SHA-bound manifest.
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
const TIMEOUT_MS = 15_000;
const hasDisplay = Boolean(process.env.DISPLAY);
const captureEvidence = process.env.EVAL_V111_VISUAL_EVIDENCE === '1';
const headSha = process.env.EVAL_V111_HEAD_SHA ?? '';
const profileRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-eval-v111-evidence-'));
const userDataDir = path.join(profileRoot, 'profile');
const xdgDir = path.join(profileRoot, 'xdg');
fs.mkdirSync(userDataDir, { recursive: true });
fs.mkdirSync(xdgDir, { recursive: true });

let child = null;
let ws = null;
let cdp = null;
const pageExceptions = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function evalJs(expression) {
  assert.ok(cdp, 'CDP must be connected before evaluation');
  return cdp.evalJsStrict(expression, TIMEOUT_MS);
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await cdp.evalJs(expression);
      if (!isEvalBusy(last) && last) return last;
    } catch {
      // Renderer may be navigating or processing IPC; retry until deadline.
    }
    await sleep(250);
  }
  throw new Error('Timed out waiting for ' + label + '; last value: ' + JSON.stringify(last));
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
      if (page) { pageUrl = page.webSocketDebuggerUrl; break; }
    } catch {
      // The DevTools profile is published before its page target is ready.
    }
    await sleep(250);
  }
  assert.ok(pageUrl, 'Electron index.html page target did not appear');
  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('Harbor Eval CDP websocket failed')), { once: true });
  });
  cdp = createCdpHarness((message) => ws.send(message), { evaluateTimeoutMs: TIMEOUT_MS });
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1200));
      return;
    }
    cdp.handleMessage(message);
  });
  await cdp.cdpCall('Runtime.enable');
  await cdp.waitFor('document.getElementById("root")?.children.length > 0', 30_000, 'React root to mount');
}

async function launchApp() {
  child = spawn(ELECTRON, [
    '.',
    '--no-sandbox',
    '--remote-debugging-port=0',
    '--user-data-dir=' + userDataDir,
  ], {
    cwd: APP_DIR,
    env: {
      ...process.env,
      XDG_CONFIG_HOME: xdgDir,
      ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => {});
  await attachCdp();
}

async function pressKey(key, code, windowsVirtualKeyCode, textValue) {
  const event = { key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode };
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    ...event,
    type: 'keyDown',
    text: textValue,
    unmodifiedText: textValue,
  });
  await cdp.cdpCall('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
}

async function capturePng(fileName) {
  const result = await cdp.cdpCall('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  assert.ok(result?.data, 'Chromium did not return PNG bytes for ' + fileName);
  const directory = path.join(REPO, 'artifacts', 'ui-acceptance', 'eval-v111');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, fileName), Buffer.from(result.data, 'base64'));
}

async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  cdp?.clearPending();
  cdp = null;
  if (!child) return;
  const proc = child;
  child = null;
  if (proc.exitCode !== null || proc.signalCode !== null) return;
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  proc.kill('SIGTERM');
  const clean = await Promise.race([exited.then(() => true), sleep(5_000).then(() => false)]);
  if (!clean && proc.exitCode === null && proc.signalCode === null) {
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
  assert.equal(pageExceptions.length, 0, 'Harbor Eval renderer threw: ' + pageExceptions.slice(0, 3).join('\n'));
});

test('real Electron Harbor catalog is keyboard operable and fits desktop + phone viewports', { skip: !hasDisplay }, async () => {
  if (captureEvidence) assert.match(headSha, /^[0-9a-f]{40}$/i, 'evidence run must be bound to the exact 40-character PR head');
  await waitFor('!!document.querySelector(".onboarding")', 30_000, 'first-run onboarding');
  assert.equal(await evalJs('(() => { const b = document.querySelector(".onboarding .row button.btn"); if (!b || b.disabled) return false; b.click(); return true; })()'), true, 'create sample bot');
  await waitFor('!document.querySelector(".onboarding") && !!document.querySelector(".chat-input textarea")', 30_000, 'chat after onboarding');

  assert.equal(await evalJs('(() => { const summary = document.querySelector("[data-testid=\\\"workspace-tools-toggle\\\"]"); if (!summary) return false; summary.click(); return true; })()'), true, 'open the Workbench tools directory');
  await waitFor('!!document.querySelector("details.workspace-tools[open] [data-nav-key=\\\"eval-v111\\\"]")', 10_000, 'Workbench tools directory exposes Harbor Eval');
  assert.equal(await evalJs('(() => { const item = document.querySelector("details.workspace-tools[open] [data-nav-key=\\\"eval-v111\\\"]"); if (!item) return false; item.click(); return true; })()'), true, 'open Harbor Eval from the Workbench tools directory');
  await waitFor('!!document.querySelector(".eval-v111-view")', 20_000, 'Harbor Eval route');
  await waitFor('document.querySelectorAll("[data-testid=\\\"eval-v111-task\\\"]").length >= 4 && document.querySelectorAll("[data-testid=\\\"eval-v111-profile\\\"]").length >= 6', 15_000, 'task and profile catalogs');

  const initial = await evalJs(`(() => {
    const taskSelector = '[data-testid="eval-v111-task"]';
    const profileSelector = '[data-testid="eval-v111-profile"]';
    return {
      mainTag: document.querySelector('.eval-v111-view')?.tagName ?? null,
      mainCount: document.querySelectorAll('main').length,
      tasks: document.querySelectorAll(taskSelector).length,
      profiles: document.querySelectorAll(profileSelector).length,
      selectedTask: document.querySelector(taskSelector + '[role="radio"][aria-checked="true"]')?.textContent?.trim(),
      selectedProfile: document.querySelector(profileSelector + '[role="radio"][aria-checked="true"]')?.textContent?.trim(),
      details: !!document.querySelector('#eval-v111-task-detail-title') && !!document.querySelector('#eval-v111-profile-detail-title'),
      sourceStatus: document.querySelector('[data-testid="eval-v111-source-status"]')?.textContent?.trim() ?? 'live'
    };
  })()`);
  assert.equal(initial.mainTag, 'MAIN', 'Harbor Eval is exposed as the primary main landmark');
  assert.equal(initial.mainCount, 1, 'Harbor Eval exposes exactly one main landmark');
  assert.equal(initial.tasks, 4, 'default Harbor task catalog renders');
  assert.equal(initial.profiles, 6, 'default Agent Profile catalog renders');
  assert.ok(initial.selectedTask?.includes('Hello file'), 'initial selected task is named');
  assert.ok(initial.selectedProfile?.includes('Coding'), 'initial selected profile is named');
  assert.equal(initial.details, true, 'both details panes are present');

  // Mouse selection is reflected in the radio checked state and details.
  assert.equal(await evalJs('(() => { const b = [...document.querySelectorAll("[data-testid=\\\"eval-v111-task\\\"]")].find(x => x.textContent.includes("Sum CSV")); if (!b) return false; b.click(); return true; })()'), true, 'Sum CSV task receives a real mouse click');
  await waitFor('document.querySelector("[data-testid=\\\"eval-v111-task\\\"][role=\\\"radio\\\"][aria-checked=\\\"true\\\"]")?.textContent?.includes("Sum CSV")', 5_000, 'mouse selection updates the pressed task');
  await waitFor('document.querySelector("#eval-v111-task-detail-title")?.textContent?.includes("Sum CSV")', 5_000, 'selected Sum CSV details');

  // A single-select radio group has one tab stop and arrow-key navigation.
  assert.equal(await evalJs('(() => { const b = document.querySelector("[data-testid=\\\"eval-v111-task\\\"][role=\\\"radio\\\"][aria-checked=\\\"true\\\"]"); if (!b) return false; b.focus(); return document.activeElement === b; })()'), true, 'selected task radio receives keyboard focus');
  await pressKey('ArrowDown', 'ArrowDown', 40, '');
  await waitFor('document.querySelector("[data-testid=\\\"eval-v111-task\\\"][role=\\\"radio\\\"][aria-checked=\\\"true\\\"]")?.textContent?.includes("Fix add") && document.activeElement?.textContent?.includes("Fix add")', 5_000, 'ArrowDown selects and focuses the next task');
  await waitFor('document.querySelector("[data-testid=\\\"eval-v111-task-announcement\\\"]")?.textContent?.includes("Fix add")', 5_000, 'selection uses a concise live announcement');
  await pressKey('ArrowUp', 'ArrowUp', 38, '');
  await waitFor('document.querySelector("[data-testid=\\\"eval-v111-task\\\"][role=\\\"radio\\\"][aria-checked=\\\"true\\\"]")?.textContent?.includes("Sum CSV")', 5_000, 'ArrowUp returns to the previous task');

  const semantics = await evalJs('(() => ({'
    + 'taskRadios: [...document.querySelectorAll("[data-testid=\\\"eval-v111-task\\\"]")].every(x => x.tagName === "BUTTON" && x.getAttribute("role") === "radio" && x.hasAttribute("aria-checked") && x.tabIndex === (x.getAttribute("aria-checked") === "true" ? 0 : -1)),'
    + 'profileRadios: [...document.querySelectorAll("[data-testid=\\\"eval-v111-profile\\\"]")].every(x => x.tagName === "BUTTON" && x.getAttribute("role") === "radio" && x.hasAttribute("aria-checked") && x.tabIndex === (x.getAttribute("aria-checked") === "true" ? 0 : -1)),'
    + 'radioGroups: document.querySelectorAll("[role=\\\"radiogroup\\\"]").length === 2,'
    + 'labelledSections: !!document.querySelector("#eval-v111-tasks-title") && !!document.querySelector("#eval-v111-profiles-title"),'
    + 'liveAnnouncements: ["eval-v111-task-announcement","eval-v111-profile-announcement"].every(id => { const node = document.querySelector("[data-testid=\\\""+id+"\\\"]"); return node?.getAttribute("role") === "status" && node.getAttribute("aria-live") === "polite" && node.getAttribute("aria-atomic") === "true"; }),'
    + 'detailsAreNotLive: document.querySelectorAll(".eval-v111-detail[aria-live]").length === 0'
    + ' }))()');
  assert.deepEqual(semantics, { taskRadios: true, profileRadios: true, radioGroups: true, labelledSections: true, liveAnnouncements: true, detailsAreNotLive: true }, 'radio controls and concise announcements expose correct semantics');

  await cdp.cdpCall('Page.enable');
  await cdp.cdpCall('Accessibility.enable');
  await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(300);
  const desktop = await evalJs('(() => ({'
    + 'width: document.documentElement.clientWidth,'
    + 'scrollWidth: document.documentElement.scrollWidth,'
    + 'viewWidth: document.querySelector(".eval-v111-view")?.clientWidth ?? 0,'
    + 'viewScrollWidth: document.querySelector(".eval-v111-view")?.scrollWidth ?? 0,'
    + 'columns: getComputedStyle(document.querySelector(".eval-v111-grid")).gridTemplateColumns'
    + ' }))()');
  assert.equal(desktop.width, desktop.scrollWidth, 'desktop document has no horizontal overflow: ' + JSON.stringify(desktop));
  assert.equal(desktop.viewWidth, desktop.viewScrollWidth, 'desktop Eval view has no horizontal overflow: ' + JSON.stringify(desktop));
  if (captureEvidence) {
    const tree = await cdp.cdpCall('Accessibility.getFullAXTree');
    const axSummary = (tree.nodes ?? []).map((node) => ({
      role: node.role?.value ?? null,
      name: node.name?.value ?? null,
      focusable: node.properties?.find((property) => property.name === 'focusable')?.value?.value ?? null,
      checked: node.properties?.find((property) => property.name === 'checked')?.value?.value ?? null,
    })).filter((node) => node.name || node.role).slice(0, 240);
    const directory = path.join(REPO, 'artifacts', 'ui-acceptance', 'eval-v111');
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'harbor-eval-ax-tree.json'), JSON.stringify(axSummary, null, 2) + '\n');
    assert.ok(axSummary.some((node) => ['radio', 'radioButton'].includes(node.role) && String(node.name).includes('Hello file')), 'AX tree exposes a named Harbor task radio');
    assert.ok(axSummary.some((node) => ['radio', 'radioButton'].includes(node.role) && String(node.name).includes('Coding')), 'AX tree exposes a named Agent Profile radio');
    await capturePng('harbor-eval-desktop-1440x900.png');
  }

  await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await sleep(300);
  const collapsed = await evalJs('(() => { const sidebar = document.querySelector("[data-testid=\\\"sidebar\\\"]"); const toggle = document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]"); if (!sidebar || !toggle) return false; if (!sidebar.classList.contains("collapsed")) toggle.click(); return true; })()');
  assert.equal(collapsed, true, 'sidebar can be collapsed for phone viewport');
  await waitFor('document.querySelector("[data-testid=\\\"sidebar\\\"]")?.classList.contains("collapsed")', 5_000, 'collapsed phone sidebar');

  const phone = await evalJs('(() => ({'
    + 'width: document.documentElement.clientWidth,'
    + 'scrollWidth: document.documentElement.scrollWidth,'
    + 'viewWidth: document.querySelector(".eval-v111-view")?.clientWidth ?? 0,'
    + 'viewScrollWidth: document.querySelector(".eval-v111-view")?.scrollWidth ?? 0,'
    + 'columns: getComputedStyle(document.querySelector(".eval-v111-grid")).gridTemplateColumns,'
    + 'browserColumns: [...document.querySelectorAll(".eval-v111-browser")].map(x => getComputedStyle(x).gridTemplateColumns)'
    + ' }))()');
  assert.equal(phone.width, 390, 'phone viewport is 390px');
  assert.equal(phone.width, phone.scrollWidth, 'phone document has no horizontal overflow: ' + JSON.stringify(phone));
  assert.equal(phone.viewWidth, phone.viewScrollWidth, 'phone Eval view has no horizontal overflow: ' + JSON.stringify(phone));
  assert.ok(phone.browserColumns.every(value => value.trim().split(/\s+/).length === 1), 'phone browsers stack to one column: ' + JSON.stringify(phone));
  if (captureEvidence) {
    await capturePng('harbor-eval-phone-390x844.png');
    const directory = path.join(REPO, 'artifacts', 'ui-acceptance', 'eval-v111');
    fs.writeFileSync(path.join(directory, 'harbor-eval-acceptance.json'), JSON.stringify({
      headSha,
      desktop: { viewport: '1440x900', ...desktop },
      phone: { viewport: '390x844', ...phone },
      controls: { ...semantics, keyboardArrowNavigation: true, mouseSelection: true },
      catalog: { tasks: initial.tasks, profiles: initial.profiles, sourceStatus: initial.sourceStatus },
      chromiumAccessibilityTree: 'captured',
      spokenScreenReaderAcceptance: false,
    }, null, 2) + '\n');
  }
});
