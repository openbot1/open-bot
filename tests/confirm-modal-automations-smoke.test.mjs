/**
 * CDP smoke for the v0.64 ConfirmModal + automation run history — the
 * REAL Electron app under xvfb.
 *
 * Drives the Automations screen in the production build:
 * - Creates a notify automation through the UI, clicks Run Now, and
 *   captures the real optimistic Live runs row before the local action
 *   settles; checks its landmark/list semantics and aria-busy control.
 * - Verifies the "Run history" tab lists the settled run (status ok)
 *   and the detail panel shows its log text (`Notified: ...`).
 * - Deletes the automation: the in-app confirm modal opens (no native
 *   dialog); Cancel leaves the automation in place; confirming deletes
 *   it. This is the behavioural check for ConfirmModal — Cancel runs
 *   nothing, Confirm runs the action.
 *
 * The notify action needs no provider, so this exercises real local UI
 * state without external credentials. Fails on renderer exceptions.
 *
 * Skips when there is no DISPLAY — same convention as the other smokes.
 *
 * Run: xvfb-run -a node --test tests/confirm-modal-automations-smoke.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';
import { readDevToolsPort } from '../scripts/ci/read-devtools-active-port.mjs';
import { processGroupExists, signalAppProcessTree, waitForExit, waitForProcessGroupExit } from './process-tree.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const APP_DIR = path.join(REPO, 'apps', 'desktop');
const JS_TIMEOUT_MS = 15000;

const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const xdgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-confirm-smoke-xdg-'));
const cdpUserDataDir = path.join(xdgDir, 'electron-profile');
let child = null;
let childSpawnError = null;
let childExit = null;
let childStderr = '';
let cdpPort = null;
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];

function evalJs(expression, timeoutMs = JS_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP evaluate timed out after ${timeoutMs}ms: ${expression.slice(0, 120)}`));
    }, timeoutMs);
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

async function cdpCall(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP ${method} timed out after 15000ms`));
    }, 15000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP ${method}: ${message.error.message ?? JSON.stringify(message.error)}`));
      resolve(message.result ?? {});
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function focusTab(tabId) {
  return evalJs(`(() => {
    const tab = document.getElementById(${JSON.stringify(tabId)});
    if (!tab) return false;
    tab.focus();
    return document.activeElement === tab;
  })()`);
}

async function pressKey(key, virtualKeyCode) {
  const event = { key, code: key, windowsVirtualKeyCode: virtualKeyCode, nativeVirtualKeyCode: virtualKeyCode };
  await cdpCall('Input.dispatchKeyEvent', { ...event, type: 'keyDown' });
  await cdpCall('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
}

const keyboardEvidence = [];

async function recordKeyboardObservation(key, expectedTabId) {
  const observed = await evalJs(`(() => ({
    activeElementId: document.activeElement?.id ?? null,
    selectedTabIds: [...document.querySelectorAll('[role="tab"][aria-selected="true"]')].map((tab) => tab.id),
  }))()`);
  assert.equal(observed.activeElementId, expectedTabId, key + ' moves real keyboard focus');
  assert.deepEqual(observed.selectedTabIds, [expectedTabId], key + ' updates the selected tab');
  keyboardEvidence.push({
    input: 'Chromium CDP Input.dispatchKeyEvent keyDown + keyUp',
    key,
    expectedTabId,
    observed,
  });
}

async function captureAccessibilityTree(stage) {
  await cdpCall('Accessibility.enable');
  const response = await cdpCall('Accessibility.getFullAXTree');
  const nodes = response.nodes ?? [];
  const compactNodes = nodes.map((node) => {
    const property = (name) => node.properties?.find((item) => item.name === name)?.value?.value ?? null;
    return {
      nodeId: node.nodeId,
      parentId: node.parentId ?? null,
      role: node.role?.value ?? null,
      name: node.name?.value ?? '',
      ignored: Boolean(node.ignored),
      selected: property('selected'),
      focused: property('focused'),
      disabled: property('disabled'),
      childIds: node.childIds ?? [],
    };
  });
  const tabs = compactNodes.filter((node) => node.role === 'tab' && !node.ignored);
  const tablists = compactNodes.filter((node) => node.role === 'tablist' && !node.ignored);
  assert.ok(tablists.length >= 1, stage + ': Chromium accessibility tree exposes a tablist');
  assert.ok(tabs.length >= 2, stage + ': Chromium accessibility tree exposes both tabs');
  assert.ok(tabs.every((node) => node.name.trim().length > 0), stage + ': every tab has an accessible name');
  assert.equal(tabs.filter((node) => node.selected === true).length, 1, stage + ': exactly one AX tab is selected');

  if (process.env.A11Y_EVIDENCE === '1') {
    const dir = path.join(REPO, 'artifacts', 'ui-acceptance', 'automations-accessibility');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'automations-ax-' + stage + '.json'), JSON.stringify({
      method: 'Accessibility.getFullAXTree',
      source: 'real Electron renderer over Chromium DevTools Protocol',
      stage,
      headSha: process.env.A11Y_HEAD_SHA ?? null,
      tablistCount: tablists.length,
      tabs: tabs.map(({ role, name, selected, focused, disabled }) => ({ role, name, selected, focused, disabled })),
      nodes: compactNodes,
    }, null, 2) + '\n');
  }
  return compactNodes;
}

function attachWs(pageUrl) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(pageUrl);
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP websocket failed to open'));
    ws.onclose = () => {
      const childState = childExit ? JSON.stringify(childExit) : 'still-running';
      const stderrTail = childStderr.trim().slice(-2_000) || '<empty>';
      for (const [id, handler] of pending) {
        handler({ error: { message:
          'CDP websocket closed before evaluation completed (' + id + '); child=' +
          childState + '; stderrTail=' + stderrTail } });
      }
      pending.clear();
    };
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
    try {
      if (cdpPort === null) cdpPort = readDevToolsPort(cdpUserDataDir);
      if (cdpPort === null) {
        lastFetchError = 'DevToolsActivePort not published yet';
      } else {
        const response = await fetch('http://127.0.0.1:' + cdpPort + '/json/list');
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
      }
    } catch (error) {
      if (error?.message?.includes('invalid DevToolsActivePort') || error?.message?.includes('invalid DevTools port')) {
        throw error;
      }
      lastFetchError = error.name + ': ' + error.message;
    }
    await sleep(500);
  }

  if (!pageUrl) {
    const exit = childExit ? JSON.stringify(childExit) : 'still-running';
    const stderrTail = childStderr.trim().slice(-3_000) || '<empty>';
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
  let lastMountError = null;
  while (Date.now() < mountDeadline) {
    try {
      const remainingMs = mountDeadline - Date.now();
      const n = await evalJs(
        "document.getElementById('root')?.children.length ?? 0",
        Math.min(JS_TIMEOUT_MS, remainingMs),
      );
      if (typeof n === 'number' && n > 0) return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.startsWith('CDP evaluate timed out after ')) throw error;
      lastMountError = message;
    }
    await sleep(500);
  }
  throw new Error(
    'React did not mount in the app window within 30s' +
    (lastMountError ? '; last CDP timeout: ' + lastMountError : ''),
  );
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
    detached: process.platform !== 'win32',
    env: { ...process.env, XDG_CONFIG_HOME: xdgDir, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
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
  for (const [id, handler] of pending) {
    handler({ error: { message: 'CDP session closed during Confirm Modal teardown (' + id + ')' } });
  }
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
    throw new Error('Confirm Modal Electron process tree did not exit after SIGTERM/SIGKILL; ' +
      'pid=' + (pid ?? 'unknown') + '; leaderExitCode=' + proc.exitCode +
      '; leaderSignal=' + proc.signalCode + '; groupStillExists=' + processGroupExists(pid));
  }
}

async function captureScreenshot(fileName) {
  const result = await cdpCall('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const dir = path.join(REPO, 'artifacts', 'ui-acceptance', 'automations-accessibility');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, fileName), Buffer.from(result.data, 'base64'));
}

async function waitFor(expression, timeoutMs, label, intervalMs = 300) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evalJs(expression);
      if (last) return last;
    } catch {
      // Page busy / reloading — keep polling.
    }
    await sleep(intervalMs);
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

/** Click an element by test id (returns false when absent/disabled). */
async function clickTestId(testId) {
  return evalJs(`(() => {
    const el = document.querySelector('[data-testid=${JSON.stringify(testId)}]');
    if (!el || el.disabled) return false;
    el.click();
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
  try {
    await launchApp();
  } catch (error) {
    console.error('[confirm-modal Automations Electron] launch failed: ' +
      (error instanceof Error ? error.stack : String(error)));
    throw error;
  }
});

test.after(async () => {
  let teardownComplete = false;
  try {
    await quitApp();
    teardownComplete = true;
  } finally {
    if (teardownComplete) {
      fs.rmSync(xdgDir, { recursive: true, force: true });
    } else {
      console.error('[confirm-modal Automations Electron] preserving temporary profile because process-tree teardown did not complete: ' + xdgDir);
    }
  }
  if (pageExceptions.length > 0) {
    console.error('[confirm-modal Automations Electron] renderer exceptions: ' + pageExceptions.slice(0, 8).join('\n'));
  }
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\n')}`);
});

test('smoke: run history tab + confirm modal on automation delete', { skip: !hasDisplay }, async () => {
  // Fresh profile → onboarding → one-click sample bot.
  await waitFor(`!!document.querySelector('.onboarding')`, 30_000, 'onboarding on a fresh profile');
  assert.equal(await clickButtonByText('Tạo bot mẫu'), true, 'clicking the sample-bot button');
  await waitFor(
    `!document.querySelector('.onboarding') && !!document.querySelector('.chat-input textarea')`,
    30_000,
    'chat to appear after sample-bot creation',
  );

  // Open Automations from the nav menu.
  assert.equal(await evalJs(`(() => { const details = document.querySelector('[data-testid="workspace-tools"]'); const summary = details?.querySelector('summary'); if (!details || !summary) return false; if (!details.open) summary.click(); return true; })()`), true, 'opening the native tools disclosure');
  await waitFor(`!!document.querySelector('[data-testid="workspace-nav-scroll"]')`, 10_000, 'nav dropdown to open');
  assert.equal(
    await evalJs(`(() => { const b = document.querySelector('[data-nav-key="automations"]'); if (!b) return false; b.click(); return true; })()`),
    true,
    'picking Automations in the menu',
  );
  await waitFor(`!!document.querySelector('#automation-name')`, 15_000, 'automation create form');

  const initialAutomationsAx = await captureAccessibilityTree('initial');
  const selectedBotLabel = await evalJs(
    `document.querySelector('label[for="automation-bot"]')?.textContent?.trim() ?? ''`,
  );
  assert.ok(selectedBotLabel, 'the selected-bot selector has visible localized label text');
  assert.ok(
    initialAutomationsAx.some((node) => node.role === 'combobox' && node.name === selectedBotLabel),
    'the selected-bot combobox name in Chromium AX matches its visible localized label',
  );

  // Create a notify automation (defaults: interval trigger, notify action).
  assert.equal(await typeInto('#automation-name', 'Smoke Notify'), true, 'typing the automation name');
  assert.equal(await typeInto('#automation-message', 'smoke hi'), true, 'typing the notify message');
  assert.equal(await clickTestId('automation-create'), true, 'clicking create');
  await waitFor(`document.body.textContent.includes('Smoke Notify')`, 10_000, 'automation card to appear');

  // Verify the real renderer exposes a labelled tablist with a single selected tab.
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="automations-tab-list"]')?.closest('[role="tablist"]')?.getAttribute('aria-orientation')`),
    'horizontal',
    'workspace tabs expose horizontal tablist semantics',
  );
  assert.equal(
    await evalJs(`document.querySelectorAll('[role="tab"][aria-selected="true"]').length`),
    1,
    'exactly one tab is selected',
  );
  assert.equal(
    await evalJs(`document.querySelector('[role="tab"][aria-selected="true"]')?.id`),
    'automations-tab-list',
    'List starts selected',
  );

  assert.equal(
    await evalJs(`['automations-tab-list', 'automations-tab-history'].every((id) => {
      const tab = document.getElementById(id);
      const targetId = tab?.getAttribute('aria-controls');
      return Boolean(targetId && document.getElementById(targetId));
    })`),
    true,
    'both aria-controls references resolve to mounted tabpanels',
  );

  // Use CDP input events so Chromium processes keyboard input through its real event pipeline.
  assert.equal(await focusTab('automations-tab-list'), true, 'focus the selected List tab');
  await pressKey('ArrowRight', 39);
  await waitFor(
    `document.activeElement?.id === 'automations-tab-history' && document.getElementById('automations-tab-history')?.getAttribute('aria-selected') === 'true'`,
    5000,
    'real ArrowRight input selects and focuses History',
  );

  assert.equal(await evalJs(`document.getElementById('automations-panel-list')?.hidden`), true, 'inactive List panel is hidden but mounted');
  assert.equal(await evalJs(`document.getElementById('automations-panel-history')?.hidden`), false, 'active History panel is exposed');
  await recordKeyboardObservation('ArrowRight', 'automations-tab-history');
  await captureAccessibilityTree('after-arrow-right');
  assert.equal(
    await evalJs(`document.getElementById('automations-panel-history')?.getAttribute('aria-labelledby')`),
    'automations-tab-history',
    'History panel is labelled by its tab',
  );

  await pressKey('ArrowLeft', 37);
  await waitFor(
    `document.activeElement?.id === 'automations-tab-list' && document.getElementById('automations-tab-list')?.getAttribute('aria-selected') === 'true'`,
    5000,
    'real ArrowLeft input returns focus to List',
  );

  assert.equal(await evalJs(`document.getElementById('automations-panel-history')?.hidden`), true, 'inactive History panel is hidden but mounted');
  assert.equal(await evalJs(`document.getElementById('automations-panel-list')?.hidden`), false, 'active List panel is exposed');
  await recordKeyboardObservation('ArrowLeft', 'automations-tab-list');
  await captureAccessibilityTree('after-arrow-left');

  await pressKey('End', 35);
  await waitFor(
    `document.activeElement?.id === 'automations-tab-history' && document.getElementById('automations-tab-history')?.getAttribute('aria-selected') === 'true'`,
    5000,
    'real End input selects and focuses the last tab',
  );
  await recordKeyboardObservation('End', 'automations-tab-history');
  await captureAccessibilityTree('after-end');

  // Return to List via the real Home key before running the automation.
  await pressKey('Home', 36);
  await waitFor(
    `document.activeElement?.id === 'automations-tab-list' && document.getElementById('automations-tab-list')?.getAttribute('aria-selected') === 'true'`,
    5000,
    'real Home input selects and focuses the first tab',
  );
  await recordKeyboardObservation('Home', 'automations-tab-list');
  await captureAccessibilityTree('after-home');

  if (process.env.A11Y_EVIDENCE === '1') {
    const dir = path.join(REPO, 'artifacts', 'ui-acceptance', 'automations-accessibility');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'automations-keyboard-evidence.json'), JSON.stringify({
      headSha: process.env.A11Y_HEAD_SHA ?? null,
      inputMethod: 'Chromium CDP Input.dispatchKeyEvent keyDown + keyUp',
      keys: keyboardEvidence,
      limitation: 'Chromium accessibility tree capture only; not a spoken NVDA/VoiceOver/Narrator transcript or a human screen-reader sign-off.',
    }, null, 2) + '\n');
  }

  // Prime CDP screenshot capture before the short-lived running state starts.
  if (process.env.A11Y_EVIDENCE === '1') await cdpCall('Page.enable');
  // Click the real Run Now control, then wait for React to commit the
  // optimistic running state while the real IPC request is in flight.
  assert.equal(await clickTestId('automation-run-now'), true, 'clicking Run now once');
  const liveRunEvidence = await waitFor(`(() => {
    const button = document.querySelector('[data-testid="automation-run-now"]');
    const region = document.querySelector('[data-testid="automation-live-runs"]');
    const list = document.querySelector('[data-testid="automation-live-run-list"]');
    const row = document.querySelector('[data-testid="automation-live-run-row"]');
    if (!button || !region || !list || !row) return null;
    return {
      regionRole: region.getAttribute('role'),
      regionLabelledBy: region.getAttribute('aria-labelledby'),
      listLive: list.getAttribute('aria-live'),
      listRelevant: list.getAttribute('aria-relevant'),
      rowName: row.querySelector('.automation-live-run-row__name')?.textContent?.trim() ?? null,
      rowStatus: row.querySelector('.automation-live-run-row__status')?.textContent?.trim() ?? null,
      automationId: row.getAttribute('data-automation-id'),
      runButtonBusy: button.getAttribute('aria-busy'),
      runButtonDisabled: button.disabled,
    };
  })()`, 5000, 'the React-rendered Live runs row while the real IPC request is pending', 20);
  // Capture immediately, before the fast notify action can settle and remove the live row.
  if (process.env.A11Y_EVIDENCE === '1') await captureScreenshot('automations-live-run-desktop.png');
  assert.equal(liveRunEvidence.regionRole, 'region', 'Live runs has a named landmark');
  assert.equal(liveRunEvidence.regionLabelledBy, 'automation-live-runs-title', 'Live runs landmark has a visible heading');
  assert.equal(liveRunEvidence.listLive, 'polite', 'live execution updates are announced politely');
  assert.equal(liveRunEvidence.listRelevant, 'additions removals', 'live list announces execution arrival and completion');
  assert.equal(liveRunEvidence.rowName, 'Smoke Notify', 'the live row names the active automation');
  assert.ok(liveRunEvidence.rowStatus, 'the live row exposes a readable running status');
  assert.ok(liveRunEvidence.automationId, 'the live row exposes its automation identity');
  assert.equal(liveRunEvidence.runButtonBusy, 'true', 'Run Now exposes aria-busy during execution');
  assert.equal(liveRunEvidence.runButtonDisabled, true, 'Run Now is disabled during execution');
  if (process.env.A11Y_EVIDENCE === '1') {
    const dir = path.join(REPO, 'artifacts', 'ui-acceptance', 'automations-accessibility');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'automations-live-run-dom.json'), JSON.stringify({
      headSha: process.env.A11Y_HEAD_SHA ?? null,
      source: 'real Electron renderer over Chromium DevTools Protocol',
      method: 'real Run Now UI click followed by 20ms CDP polling for the React-committed optimistic running DOM; no bridge mocking',
      evidence: liveRunEvidence,
    }, null, 2) + '\n');
  }
  await pressKey('End', 35);
  await waitFor(
    `document.activeElement?.id === 'automations-tab-history' && document.getElementById('automations-tab-history')?.getAttribute('aria-selected') === 'true'`,
    5000,
    'real End input opens Run history after Run now',
  );
  await recordKeyboardObservation('End-after-run', 'automations-tab-history');
  await waitFor(
    `!!document.querySelector('[data-testid="run-history-row"][data-run-status="ok"]')`,
    15_000,
    'history row with ok status',
  );
  const rowText = await evalJs(`document.querySelector('[data-testid="run-history-row"]')?.textContent ?? ''`);
  assert.ok(rowText.includes('Smoke Notify'), `history row names the automation, got: ${rowText}`);
  const matchingRunRows = await evalJs(`[...document.querySelectorAll('[data-testid="run-history-row"]')]
    .filter((row) => row.textContent.includes('Smoke Notify'))
    .map((row) => ({
      id: row.getAttribute('data-run-id'),
      status: row.getAttribute('data-run-status'),
      text: row.textContent.trim(),
    }))`);
  assert.equal(
    matchingRunRows.length,
    1,
    `one click must produce exactly one history row; got ${JSON.stringify(matchingRunRows)}`,
  );
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="run-history-row"]')?.tagName`),
    'BUTTON',
    'history row is a native keyboard-operable button',
  );

  // Detail panel shows the run log.
  assert.equal(await clickTestId('run-history-row'), true, 'clicking the history row');
  await waitFor(`!!document.querySelector('[data-testid="run-history-detail"]')`, 10_000, 'detail panel to open');
  const detailText = await evalJs(`document.querySelector('[data-testid="run-history-detail"]')?.textContent ?? ''`);
  assert.ok(detailText.includes('Notified: smoke hi'), `detail shows the run output, got: ${detailText.slice(0, 300)}`);

  // Delete: Cancel first — the automation must stay. Focus the opener before
  // activating it so the shared hook can restore the exact initiating control.
  assert.equal(await clickTestId('automations-tab-list'), true, 'back to the automation list');
  assert.equal(await evalJs(`(() => {
    const button = document.querySelector('[data-testid="automation-delete"]');
    if (!button || button.disabled) return false;
    button.focus();
    if (document.activeElement !== button) return false;
    button.click();
    return true;
  })()`), true, 'focusing and clicking delete');
  await waitFor(`!!document.querySelector('[data-testid="confirm-modal"]')`, 10_000, 'confirm modal to open');
  const modalText = await evalJs(`document.querySelector('[data-testid="confirm-modal"]')?.textContent ?? ''`);
  assert.ok(modalText.includes('Smoke Notify'), `modal asks about the automation, got: ${modalText.slice(0, 200)}`);
  const modalSemantics = await evalJs(`(() => {
    const dialog = document.querySelector('[data-testid="confirm-modal"]');
    const titleId = dialog?.getAttribute('aria-labelledby');
    const messageId = dialog?.getAttribute('aria-describedby');
    return {
      role: dialog?.getAttribute('role'),
      modal: dialog?.getAttribute('aria-modal'),
      titleResolves: Boolean(titleId && dialog.querySelector('#' + CSS.escape(titleId))?.textContent.trim()),
      messageResolves: Boolean(messageId && dialog.querySelector('#' + CSS.escape(messageId))?.textContent.trim()),
    };
  })()`);
  assert.deepEqual(modalSemantics, {
    role: 'alertdialog',
    modal: 'true',
    titleResolves: true,
    messageResolves: true,
  }, 'ConfirmModal exposes a correctly labelled alertdialog');
  await waitFor(`document.activeElement?.dataset.testid === 'confirm-modal-cancel'`, 10_000, 'safe Cancel to receive initial focus');
  await pressKey('Tab', 9);
  await waitFor(`document.activeElement?.dataset.testid === 'confirm-modal-confirm'`, 5_000, 'Tab from Cancel to Confirm');
  await pressKey('Tab', 9);
  await waitFor(`document.activeElement?.dataset.testid === 'confirm-modal-cancel'`, 5_000, 'Tab from Confirm wraps to Cancel');
  await pressKey('Tab', 9);
  await waitFor(`document.activeElement?.dataset.testid === 'confirm-modal-confirm'`, 5_000, 'Tab loop remains inside alertdialog');
  assert.equal(await clickTestId('confirm-modal-cancel'), true, 'clicking Cancel');
  await waitFor(`!document.querySelector('[data-testid="confirm-modal"]')`, 10_000, 'confirm modal to close on Cancel');
  await waitFor(
    `document.activeElement?.dataset.testid === 'automation-delete'`,
    5_000,
    'Cancel restores focus to the exact automation Delete trigger',
  );
  assert.ok(
    await evalJs(`document.body.textContent.includes('Smoke Notify')`),
    'Cancel must leave the automation in place',
  );

  // Delete again and confirm — the automation must go. The opener disappears
  // with its row, so the shared hook transfers focus to a stable workspace action.
  assert.equal(await evalJs(`(() => {
    const button = document.querySelector('[data-testid="automation-delete"]');
    if (!button || button.disabled) return false;
    button.focus();
    if (document.activeElement !== button) return false;
    button.click();
    return true;
  })()`), true, 'focusing and clicking delete again');
  await waitFor(`!!document.querySelector('[data-testid="confirm-modal"]')`, 10_000, 'confirm modal to reopen');
  await waitFor(`document.activeElement?.dataset.testid === 'confirm-modal-cancel'`, 10_000, 'safe Cancel focus on reopen');
  assert.equal(await clickTestId('confirm-modal-confirm'), true, 'clicking Confirm');
  await waitFor(`!document.body.textContent.includes('Smoke Notify')`, 10_000, 'automation gone after confirm');
  await waitFor(
    `!document.querySelector('[data-testid="confirm-modal"]') && document.activeElement?.dataset.testid === 'automations-tab-list'`,
    5_000,
    'confirmation of a removed opener transfers focus to the stable workspace fallback',
  );
});
