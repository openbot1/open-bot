/**
 * Renderer regression test for UpdateBanner policy precedence.
 *
 * Runs the real component in an Electron/Chromium renderer under xvfb.
 * It dismisses an optional update, then simulates the server requiring an
 * update during the same mounted session. The mandatory banner must return.
 *
 * Run: xvfb-run -a node --test tests/update-banner-policy-required-renderer.test.mjs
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
const CDP_PORT = 23000 + (process.pid % 10000);
const JS_TIMEOUT_MS = 15000;
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-update-banner-policy-'));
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
      reject(new Error(`CDP evaluate timed out after ${JS_TIMEOUT_MS}ms: ${expression.slice(0, 120)}`));
    }, JS_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP ${message.error.message ?? JSON.stringify(message.error)}`));
      const details = message.result?.exceptionDetails;
      if (details) return reject(new Error(`evaluate threw: ${JSON.stringify(details).slice(0, 500)}`));
      resolve(message.result?.result?.value);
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
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') {
        pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1000));
        return;
      }
      if (message.id && pending.has(message.id)) {
        const callback = pending.get(message.id);
        pending.delete(message.id);
        callback(message);
      }
    };
  });
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  while (Date.now() < deadline) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      const page = targets.find((target) => target.type === 'page' && target.url.includes('harness.html'));
      if (page) {
        pageUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // DevTools is not listening yet.
    }
    await sleep(500);
  }
  assert.ok(pageUrl, `CDP page target did not appear in ${CDP_DEADLINE_MS / 1000}s`);
  await attachWs(pageUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
  const mountDeadline = Date.now() + 30_000;
  while (Date.now() < mountDeadline) {
    if (await evalJs(`typeof window.__mountUpdateBanner === 'function'`)) return;
    await sleep(500);
  }
  throw new Error('update banner harness did not expose its mount function');
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-update-banner-policy-harness',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 900,
    height: 650,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'harness.html'));
});
`, 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), `<!doctype html>
<meta charset="utf-8">
<title>UpdateBanner policy-required regression</title>
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'update-banner-policy-required-harness.tsx')],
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
  if (ws) {
    try { ws.close(); } catch { /* already closed */ }
    ws = null;
  }
  pending.clear();
  if (!child) return;
  const process = child;
  child = null;
  const exited = new Promise((resolve) => process.once('exit', resolve));
  process.kill('SIGTERM');
  await Promise.race([exited, sleep(5000).then(() => process.kill('SIGKILL'))]);
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evalJs(expression);
      if (last) return last;
    } catch {
      // Keep polling while the renderer applies state updates.
    }
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${label}; last value: ${JSON.stringify(last)}`);
}

test.before(async () => {
  if (!hasDisplay) return;
  await launchHarness();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\n')}`);
});

test('renderer: a mandatory update reappears after an optional banner was dismissed', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs('window.__mountUpdateBanner()'), true, 'mounting the optional update state');
  await waitFor(`!!document.querySelector('[data-testid="update-banner-dismiss"]')`, 10_000, 'optional dismiss button');
  assert.equal(
    await evalJs(`!!document.querySelector('[data-testid="update-banner"]')`),
    true,
    'optional update banner is visible',
  );
  assert.deepEqual(
    await evalJs(`(() => { const banner = document.querySelector('[data-testid="update-banner"]'); return banner ? { role: banner.getAttribute('role'), ariaLive: banner.getAttribute('aria-live'), ariaAtomic: banner.getAttribute('aria-atomic') } : null; })()`),
    { role: 'status', ariaLive: 'polite', ariaAtomic: 'true' },
    'optional update uses a polite atomic status live region',
  );
  assert.equal(
    await evalJs(`(() => { const button = document.querySelector('[data-testid="update-banner-dismiss"]'); if (!button) return false; button.click(); return true; })()`),
    true,
    'dismissing the optional update',
  );
  await waitFor(`!document.querySelector('[data-testid="update-banner"]')`, 10_000, 'optional banner to be dismissed');

  assert.equal(await evalJs('window.__requireUpdateByPolicy()'), true, 'switching the same mounted component to a mandatory update');
  await waitFor(`!!document.querySelector('[data-testid="update-banner"]')`, 10_000, 'mandatory update banner to reappear');
  assert.deepEqual(
    await evalJs(`(() => { const banner = document.querySelector('[data-testid="update-banner"]'); return banner ? { role: banner.getAttribute('role'), ariaLive: banner.getAttribute('aria-live'), ariaAtomic: banner.getAttribute('aria-atomic') } : null; })()`),
    { role: 'alert', ariaLive: 'assertive', ariaAtomic: 'true' },
    'mandatory update uses an assertive atomic alert',
  );
  assert.equal(
    await evalJs(`!!document.querySelector('[data-testid="update-banner-dismiss"]')`),
    false,
    'mandatory update cannot be dismissed',
  );
});
