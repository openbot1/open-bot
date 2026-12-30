/**
 * Real Electron / Chromium visual acceptance for BudgetMeter.
 * Exercises over-budget and unavailable-value states at desktop and phone sizes.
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
const CDP_PORT = 12100 + (process.pid % 700);
const JS_TIMEOUT_MS = 15000;
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-budget-meter-visual-'));
const bundlePath = path.join(tmpDir, 'bundle.js');

let child = null;
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];
let childStderr = '';

function cdpCall(method, params = {}) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    return Promise.reject(new Error('CDP page websocket is not open'));
  }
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
    try {
      ws.send(JSON.stringify({ id, method, params }));
    } catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(error);
    }
  });
}

function evalJs(expression) {
  return cdpCall('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  }).then((result) => {
    const details = result.exceptionDetails;
    if (details) throw new Error(`Browser evaluation threw: ${JSON.stringify(details).slice(0, 500)}`);
    return result.result?.value;
  });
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
      const response = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      if (response.ok) {
        const targets = await response.json();
        const page = targets.find((target) => target.type === 'page' && target.url.includes('budget-meter-harness.html'));
        if (page) { pageUrl = page.webSocketDebuggerUrl; break; }
      }
    } catch {
      // Electron is starting; retry until the shared CDP deadline.
    }
    await sleep(400);
  }
  assert.ok(pageUrl, `BudgetMeter CDP page did not appear within ${CDP_DEADLINE_MS / 1000}s`);
  await attachWs(pageUrl);
  await cdpCall('Runtime.enable');
  await cdpCall('Page.enable');
  await waitFor(`typeof window.__setBudgetMeterScenario === 'function'`, 30000, 'BudgetMeter fixture mount API');
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await evalJs(expression);
      if (last) return last;
    } catch {
      // Page may still be mounting.
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${label}; last value: ${JSON.stringify(last)}; renderer exceptions: ${pageExceptions.slice(0, 2).join(' | ')}; Electron stderr: ${childStderr.slice(-3000)}`);
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-budget-meter-visual',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1100,
    height: 820,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'budget-meter-harness.html'));
});
`, 'utf8');
  const productionStyles = fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'budget-meter-harness.html'), `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>BudgetMeter real Electron acceptance</title>
<style>
${productionStyles}
:root {
  --bg: #f4f1e8;
  --bg-panel: #fffdf8;
  --text: #292923;
  --muted: #6f6c62;
  --border: #d8d3c8;
}
body { margin: 0; padding: 28px; background: var(--bg); color: var(--text); font-family: system-ui, sans-serif; }
@media (max-width: 560px) { body { padding: 14px; } }
</style>
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'budget-meter-visual-harness.tsx')],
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
  child.stderr.on('data', (chunk) => { childStderr = (childStderr + chunk.toString()).slice(-6000); });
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

async function capture(state, width, height, mobile, fileName) {
  await cdpCall('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  const result = await cdpCall('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  assert.ok(result.data, 'Chromium returned screenshot bytes');
  const output = path.join(REPO, 'artifacts', 'ui-acceptance', 'budget-meter');
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, fileName), Buffer.from(result.data, 'base64'));
  return fileName;
}

test('BudgetMeter renders over-budget and indeterminate ARIA states in real Electron at desktop and phone sizes', {
  // The shared Standard CI runs under xvfb too. Capture revision-bound
  // screenshots only in the dedicated workflow that supplies the exact PR SHA.
  skip: !hasDisplay || !process.env.BUDGET_METER_EVIDENCE_HEAD_SHA,
}, async () => {
  const revision = process.env.BUDGET_METER_EVIDENCE_HEAD_SHA;
  assert.match(revision ?? '', /^[0-9a-f]{40}$/, 'evidence must be bound to the exact pull-request head');
  await launchHarness();
  const output = path.join(REPO, 'artifacts', 'ui-acceptance', 'budget-meter');
  fs.mkdirSync(output, { recursive: true });
  const states = [];

  for (const state of ['over', 'unknown']) {
    assert.equal(await evalJs(`window.__setBudgetMeterScenario(${JSON.stringify(state)})`), true, `mount ${state} state`);
    await waitFor(`document.body.dataset.budgetState === ${JSON.stringify(state)} && !!document.querySelector('[role="progressbar"]')`, 10000, `${state} BudgetMeter render`);
    const aria = await evalJs(`(() => {
      const node = document.querySelector('[role="progressbar"]');
      return {
        role: node?.getAttribute('role') ?? null,
        name: node?.getAttribute('aria-label') ?? null,
        valueNow: node?.getAttribute('aria-valuenow') ?? null,
        valueText: node?.getAttribute('aria-valuetext') ?? null,
        min: node?.getAttribute('aria-valuemin') ?? null,
        max: node?.getAttribute('aria-valuemax') ?? null
      };
    })()`);
    assert.equal(aria.role, 'progressbar');
    assert.ok(typeof aria.name === 'string' && aria.name.length > 0, 'progressbar must have a localized accessible name');
    assert.equal(aria.min, '0');
    assert.equal(aria.max, '100');
    if (state === 'over') {
      assert.equal(aria.valueNow, '100', 'ARIA numeric value must be clamped to 0–100');
      assert.match(aria.valueText ?? '', /^124%/, 'aria-valuetext preserves the true over-budget percentage');
    } else {
      assert.equal(aria.valueNow, null, 'missing percentage must omit aria-valuenow');
      assert.equal(aria.valueText, null, 'missing percentage must omit aria-valuetext');
    }

    const prefix = `budget-meter-${state}`;
    const screenshots = [
      await capture(state, 1440, 900, false, `${prefix}-desktop-1440x900.png`),
      await capture(state, 390, 844, true, `${prefix}-mobile-390x844.png`),
    ];
    states.push({ state, aria, screenshots, viewports: [{ width: 1440, height: 900 }, { width: 390, height: 844 }] });
    await cdpCall('Emulation.clearDeviceMetricsOverride');
  }

  fs.writeFileSync(path.join(output, 'budget-meter-evidence.json'), JSON.stringify({
    headSha: revision,
    runtime: 'real Electron / Chromium DevTools Protocol',
    component: 'BudgetMeter',
    states,
  }, null, 2) + '\n');
});

test.after(async () => {
  await quitApp();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\n')}`);
});
