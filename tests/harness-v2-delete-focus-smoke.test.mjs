/**
 * Real Electron/CDP smoke for Harness v2 routine-delete modal focus and async
 * completion ordering. Uses the actual renderer component with in-memory IPC.
 *
 * Run: xvfb-run -a node --test tests/harness-v2-delete-focus-smoke.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const CDP_PORT = 10320 + (process.pid % 300);
const JS_TIMEOUT_MS = 15000;
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-harness-v2-delete-'));
const bundlePath = path.join(tmpDir, 'bundle.js');

let child = null;
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];

function evalJs(expression) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP evaluate timed out after ${JS_TIMEOUT_MS}ms: ${expression.slice(0, 160)}`));
    }, JS_TIMEOUT_MS);
    pending.set(id, (m) => {
      clearTimeout(timer);
      if (m.error) return reject(new Error(`CDP ${m.error.message ?? JSON.stringify(m.error)}`));
      const details = m.result?.exceptionDetails;
      if (details) return reject(new Error(`evaluate threw: ${JSON.stringify(details).slice(0, 700)}`));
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
      reject(new Error(`CDP command timed out: ${method}`));
    }, JS_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP ${method}: ${message.error.message ?? JSON.stringify(message.error)}`));
      resolve(message.result ?? {});
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function captureHarnessDeleteEvidence() {
  if (process.env.OPENBOT_HARNESS_DELETE_EVIDENCE !== '1') return;
  const revision = process.env.OPENBOT_EVIDENCE_HEAD_SHA;
  assert.match(revision ?? '', /^[0-9a-f]{40}$/, 'screenshot evidence is bound to the exact PR head');
  const output = path.join(REPO, 'artifacts', 'ui-acceptance', 'harness-v2-delete');
  fs.mkdirSync(output, { recursive: true });
  const capture = async (width, height, mobile, filename) => {
    await cdpCall('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile,
    });
    const result = await cdpCall('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: false,
    });
    assert.ok(result.data, 'Chromium returned screenshot bytes');
    fs.writeFileSync(path.join(output, filename), Buffer.from(result.data, 'base64'));
  };
  await capture(1440, 900, false, 'harness_delete-desktop-1440x900.png');
  await capture(390, 844, true, 'harness_delete-mobile-390x844.png');
  await cdpCall('Emulation.clearDeviceMetricsOverride');
  fs.writeFileSync(path.join(output, 'harness_delete-evidence.json'), JSON.stringify({
    revision,
    runtime: 'real Electron / Chromium DevTools Protocol',
    state: 'HarnessDelete',
    screenshots: ['harness_delete-desktop-1440x900.png', 'harness_delete-mobile-390x844.png'],
    viewports: [{ width: 1440, height: 900 }, { width: 390, height: 844 }],
  }, null, 2) + '\n');
}

function attachWs(pageUrl) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(pageUrl);
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP websocket failed to open'));
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') {
        pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1000));
        return;
      }
      if (message.id && pending.has(message.id)) {
        pending.get(message.id)(message);
        pending.delete(message.id);
      }
    };
  });
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  while (Date.now() < deadline) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      const page = pages.find((item) => item.type === 'page' && item.url.includes('harness.html'));
      if (page) { pageUrl = page.webSocketDebuggerUrl; break; }
    } catch {
      // Wait for the Electron CDP endpoint to start.
    }
    await sleep(500);
  }
  assert.ok(pageUrl, `CDP page target did not appear within ${CDP_DEADLINE_MS / 1000}s`);
  await attachWs(pageUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
  const mountDeadline = Date.now() + 30_000;
  while (Date.now() < mountDeadline) {
    if (await evalJs(`typeof window.__mountHarnessV2 === 'function'`)) return;
    await sleep(300);
  }
  throw new Error('HarnessV2View fixture did not mount within 30s');
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-harness-v2-delete-smoke', private: true, version: '0.0.0', main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1000, height: 750,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'harness.html'));
});
`, 'utf8');
  const productionStyles = fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Harness v2 delete focus smoke</title>
<style>${productionStyles}</style>
<button id="outside-opener" type="button">Outside opener</button>
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'harness-v2-delete-focus-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  child = spawn(ELECTRON, [tmpDir, '--no-sandbox', `--remote-debugging-port=${CDP_PORT}`], {
    cwd: tmpDir,
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => {});
  await connectCdp();
}

async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  pending.clear();
  if (!child) return;
  const proc = child;
  child = null;
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  proc.kill('SIGTERM');
  await Promise.race([exited, sleep(5000).then(() => proc.kill('SIGKILL'))]);
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evalJs(expression);
      if (last) return last;
    } catch {
      // Retry while the renderer updates.
    }
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${label}; last value: ${JSON.stringify(last)}`);
}

const testId = (id) => `[data-testid=${JSON.stringify(id)}]`;
const clickTestId = (id) => evalJs(`(() => {
  const button = document.querySelector(${JSON.stringify(testId(id))});
  if (!button || button.disabled) return false;
  button.click();
  return true;
})()`);
const activeTestId = () => evalJs(`document.activeElement?.dataset.testid ?? ''`);
const openDelete = (routineId) => {
  const routineName = routineId.split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
  return evalJs(`(() => {
  const row = [...document.querySelectorAll('.list-item')].find((item) =>
    item.textContent.includes(${JSON.stringify(routineName)}),
  );
  const button = row?.querySelector(${JSON.stringify(testId('harness2-routine-delete'))});
  if (!button) return false;
  button.focus();
  button.click();
  return true;
})()`);
};
const resolveDelete = (id) => evalJs(`window.__resolveHarnessDelete(${JSON.stringify(id)})`);
const pendingDeletes = () => evalJs('window.__pendingHarnessDeletes()');

test.before(async () => {
  if (!hasDisplay) return;
  await launchHarness();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\n')}`);
});

test('Harness v2 routine-delete modal is named, keyboard-contained, and async-safe', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs('window.__mountHarnessV2()'), true, 'mounting the real HarnessV2View');
  await waitFor(`document.body.textContent.includes('Routine One') && document.body.textContent.includes('Routine Two')`, 10_000, 'routine list loaded');

  // Escape and Cancel restore the exact invoking Delete control.
  assert.equal(await openDelete('routine-one'), true, 'opening the first routine confirmation');
  await waitFor(`!!document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))})`, 10_000, 'delete dialog opened');
  assert.equal(await activeTestId(), 'harness2-delete-cancel', 'initial focus defaults to Cancel');
  await captureHarnessDeleteEvidence();
  assert.equal(await evalJs(`(() => {
    const dialog = document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))});
    return dialog?.getAttribute('aria-modal') === 'true' &&
      dialog.getAttribute('aria-labelledby') === dialog.querySelector('h2')?.id &&
      dialog.getAttribute('aria-describedby') === dialog.querySelector('p')?.id;
  })()`), true, 'alertdialog has accessible name and description');

  assert.equal(await evalJs(`(() => {
    const dialog = document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))});
    const selector = 'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
    const buttons = dialog
      ? [...dialog.querySelectorAll(selector)].filter((element) =>
          element.tabIndex >= 0 &&
          !element.matches(':disabled, [hidden], [aria-disabled="true"]') &&
          element.getClientRects().length > 0 &&
          getComputedStyle(element).visibility === 'visible' &&
          !element.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]'))
      : [];
    if (buttons.length !== 2) return false;
    buttons[1].focus();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    return document.activeElement?.dataset.testid === 'harness2-delete-cancel';
  })()`), true, 'Tab from Confirm wraps to Cancel');
  assert.equal(await evalJs(`(() => {
    const dialog = document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))});
    dialog?.querySelector(${JSON.stringify(testId('harness2-delete-cancel'))})?.focus();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    return document.activeElement?.dataset.testid === 'harness2-delete-confirm';
  })()`), true, 'Shift+Tab from Cancel wraps to Confirm');

  assert.equal(await evalJs(`(() => {
    const dialog = document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))});
    const confirm = dialog?.querySelector(${JSON.stringify(testId('harness2-delete-confirm'))});
    if (!dialog || !confirm) return { missingDialog: !dialog, missingConfirm: !confirm, dialogCount: document.querySelectorAll('[data-testid="harness-v2-delete-dialog"]').length, activeTestId: document.activeElement?.dataset.testid ?? '' };
    let ownerCalled = false;
    const consumeTab = (event) => {
      ownerCalled = true;
      if (event.key === 'Tab') event.preventDefault();
    };
    dialog.addEventListener('keydown', consumeTab, { once: true });
    confirm.focus();
    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    const dispatched = confirm.dispatchEvent(event);
    const state = { ownerCalled, dispatched, defaultPrevented: event.defaultPrevented, activeIsConfirm: document.activeElement === confirm, activeTestId: document.activeElement?.dataset.testid ?? '' };
    if (!(ownerCalled && !dispatched && event.defaultPrevented && state.activeIsConfirm)) throw new Error(JSON.stringify(state));
    return true;
  })()`), true, 'a nested keyboard owner can consume Tab before the delete modal trap');

  assert.equal(await evalJs(`(() => {
    const dialog = document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))});
    const confirm = dialog?.querySelector(${JSON.stringify(testId('harness2-delete-confirm'))});
    if (!dialog || !confirm) return { missingDialog: !dialog, missingConfirm: !confirm, dialogCount: document.querySelectorAll('[data-testid="harness-v2-delete-dialog"]').length, activeTestId: document.activeElement?.dataset.testid ?? '' };
    let ownerCalled = false;
    const consumeEscape = (event) => {
      ownerCalled = true;
      if (event.key === 'Escape') event.preventDefault();
    };
    dialog.addEventListener('keydown', consumeEscape, { once: true });
    confirm.focus();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    const dispatched = confirm.dispatchEvent(event);
    const state = { ownerCalled, dispatched, defaultPrevented: event.defaultPrevented, dialogStillOpen: document.querySelector('[data-testid="harness-v2-delete-dialog"]') === dialog, activeIsConfirm: document.activeElement === confirm, activeTestId: document.activeElement?.dataset.testid ?? '' };
    if (!(ownerCalled && !dispatched && event.defaultPrevented && state.dialogStillOpen && state.activeIsConfirm)) throw new Error(JSON.stringify(state));
    return true;
  })()`), true, 'a nested owner can consume Escape without closing the delete modal');

  assert.equal(await evalJs(`(() => {
    const dialog = document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))});
    const confirm = dialog?.querySelector(${JSON.stringify(testId('harness2-delete-confirm'))});
    if (!dialog || !confirm) return false;
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') event.stopPropagation();
    }, { once: true });
    confirm.focus();
    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    const dispatched = confirm.dispatchEvent(event);
    return dispatched && !event.defaultPrevented && document.activeElement === confirm;
  })()`), true, 'a nested owner can stop Tab propagation without the outer trap moving focus');

  assert.equal(await evalJs(`(() => {
    const dialog = document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))});
    const confirm = dialog?.querySelector(${JSON.stringify(testId('harness2-delete-confirm'))});
    if (!dialog || !confirm) return false;
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') event.stopPropagation();
    }, { once: true });
    confirm.focus();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    const dispatched = confirm.dispatchEvent(event);
    return dispatched && !event.defaultPrevented &&
      document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))}) === dialog &&
      document.activeElement === confirm;
  })()`), true, 'a nested owner can stop Escape propagation without closing the outer delete modal');

  await evalJs(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
  await waitFor(`!document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))})`, 10_000, 'Escape closed the dialog');
  assert.equal(await evalJs(`document.activeElement?.dataset.testid === 'harness2-routine-delete'`), true, 'Escape restores the invoking Delete control');
  assert.equal(await openDelete('routine-one'), true, 'reopening confirmation');
  await waitFor(`!!document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))})`, 10_000, 'dialog reopened for Cancel');
  assert.equal(await clickTestId('harness2-delete-cancel'), true, 'Cancel button clicked');
  await waitFor(`!document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))})`, 10_000, 'Cancel closed the dialog');
  assert.equal(await evalJs(`document.activeElement?.dataset.testid === 'harness2-routine-delete'`), true, 'Cancel restores the invoking control');

  // A still-connected Delete opener may become disabled while the dialog is open.
  // Closing must focus the stable Routines tab rather than the unavailable opener.
  assert.equal(await openDelete('routine-one'), true, 'opening confirmation for disabled-opener fallback');
  await waitFor(`!!document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))})`, 10_000, 'dialog open for disabled-opener fallback');
  assert.equal(await evalJs(`(() => {
    const row = [...document.querySelectorAll('.list-item')].find((item) => item.textContent.includes('Routine One'));
    const button = row?.querySelector(${JSON.stringify(testId('harness2-routine-delete'))});
    if (!button) return false;
    button.disabled = true;
    return button.isConnected && button.disabled;
  })()`), true, 'disabling the still-connected invoking control');
  await evalJs(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
  await waitFor(`!document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))}) && document.activeElement?.dataset.testid === 'harness2-routines-tab'`, 10_000, 'unavailable opener falls back to Routines tab');
  assert.equal(await evalJs(`(() => {
    const row = [...document.querySelectorAll('.list-item')].find((item) => item.textContent.includes('Routine One'));
    const button = row?.querySelector(${JSON.stringify(testId('harness2-routine-delete'))});
    if (!button) return false;
    button.disabled = false;
    return true;
  })()`), true, 'restoring Delete before async ordering scenarios');

  // A late completion for Routine One must not close an independently opened Routine Two dialog.
  assert.equal(await openDelete('routine-one'), true, 'opening Routine One confirm for asynchronous delete');
  await waitFor(`!!document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))})`, 10_000, 'Routine One dialog open');
  assert.equal(await clickTestId('harness2-delete-confirm'), true, 'start Routine One delete IPC');
  await waitFor(`window.__pendingHarnessDeletes().includes('routine-one')`, 10_000, 'Routine One delete IPC held');
  assert.equal(await evalJs(`(() => {
    const confirm = document.querySelector(${JSON.stringify(testId('harness2-delete-confirm'))});
    return confirm?.disabled === true &&
      confirm.getAttribute('aria-busy') === 'true' &&
      window.__harnessDeleteCallCount() === 1;
  })()`), true, 'first delete enters a single-flight busy state');
  assert.equal(await clickTestId('harness2-delete-confirm'), false, 'a repeated confirmation cannot dispatch another delete');
  assert.equal(await evalJs('window.__harnessDeleteCallCount() === 1'), true, 'duplicate click does not issue a second IPC request');
  await evalJs(`document.querySelector('.modal-backdrop')?.click()`);
  await waitFor(`!document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))})`, 10_000, 'Routine One dialog dismissed while IPC waits');

  assert.equal(await openDelete('routine-two'), true, 'opening Routine Two while Routine One IPC is pending');
  await waitFor(`!!document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))})`, 10_000, 'Routine Two dialog open');
  assert.equal(await activeTestId(), 'harness2-delete-cancel', 'Routine Two gets its own initial Cancel focus');
  assert.equal(await resolveDelete('routine-one'), true, 'resolve first deletion');
  await waitFor(`!document.body.textContent.includes('Routine One')`, 10_000, 'Routine One removed after its IPC completes');
  assert.equal(await evalJs(`document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))})?.textContent.includes('Routine Two')`), true, 'late Routine One completion leaves Routine Two dialog open');
  assert.equal(await activeTestId(), 'harness2-delete-cancel', 'late completion does not steal focus from Routine Two');

  // Confirm success while the dialog remains open, then repeat backdrop-dismiss while IPC is pending.
  assert.equal(await clickTestId('harness2-delete-confirm'), true, 'start Routine Two delete IPC');
  await waitFor(`window.__pendingHarnessDeletes().includes('routine-two')`, 10_000, 'Routine Two delete IPC held');
  assert.equal(await resolveDelete('routine-two'), true, 'resolve Routine Two deletion');
  await waitFor(`!document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))}) && !document.body.textContent.includes('Routine Two') && document.activeElement?.dataset.testid === 'harness2-routines-tab'`, 10_000, 'successful delete closes dialog and focuses Routines');

  assert.equal(await openDelete('routine-three'), true, 'opening Routine Three for backdrop-dismiss coverage');
  await waitFor(`!!document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))})`, 10_000, 'Routine Three dialog open');
  assert.equal(await clickTestId('harness2-delete-confirm'), true, 'start Routine Three delete IPC');
  await waitFor(`window.__pendingHarnessDeletes().includes('routine-three')`, 10_000, 'Routine Three delete IPC held');
  await evalJs(`document.querySelector('.modal-backdrop')?.click()`);
  await waitFor(`!document.querySelector(${JSON.stringify(testId('harness-v2-delete-dialog'))})`, 10_000, 'Routine Three backdrop dismissal');
  assert.equal(await resolveDelete('routine-three'), true, 'resolve Routine Three delete');
  await waitFor(`!document.body.textContent.includes('Routine Three') && document.activeElement?.dataset.testid === 'harness2-routines-tab'`, 10_000, 'post-backdrop completion restores Routines focus');

  assert.deepEqual(pageExceptions, [], `no uncaught renderer exceptions: ${pageExceptions.join(' | ')}`);
});
