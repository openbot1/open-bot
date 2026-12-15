/**
 * Renderer accessibility regression for Vault NO_STORAGE feedback.
 *
 * Mounts the real SettingsSecurityTab in Electron/Chromium under xvfb.
 * It checks loading/error roles, the disabled policy toggle, and the
 * relationship between the error message, toggle and retry control.
 *
 * Run: xvfb-run -a node --test tests/vault-nostorage-accessibility-renderer.test.mjs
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
const JS_TIMEOUT_MS = 15_000;
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-vault-nostorage-a11y-'));
const USER_DATA_DIR = path.join(tmpDir, 'user-data');
const bundlePath = path.join(tmpDir, 'bundle.js');

let child = null;
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];

function readDevToolsPort() {
  let contents;
  try {
    contents = fs.readFileSync(path.join(USER_DATA_DIR, 'DevToolsActivePort'), 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }

  const [portLine, webSocketPath] = contents.split(/\\r?\\n/);
  if (!portLine || !webSocketPath) return null;
  if (!/^\\d+$/.test(portLine)) {
    throw new Error('Chromium DevToolsActivePort contains a non-numeric port.');
  }
  const port = Number(portLine);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Chromium DevToolsActivePort contains an invalid TCP port: ${portLine}`);
  }
  if (!webSocketPath.startsWith('/devtools/browser/')) {
    throw new Error('Chromium DevToolsActivePort contains an invalid browser WebSocket path.');
  }
  return port;
}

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
      if (message.result?.exceptionDetails) {
        return reject(new Error(`renderer evaluation threw: ${JSON.stringify(message.result.exceptionDetails).slice(0, 500)}`));
      }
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
      const port = readDevToolsPort();
      if (port === null) {
        await sleep(300);
        continue;
      }
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = targets.find((target) => target.type === 'page' && target.url.includes('harness.html'));
      if (page) {
        pageUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // Electron has not exposed its DevTools endpoint yet.
    }
    await sleep(500);
  }
  assert.ok(pageUrl, `CDP page target did not appear within ${CDP_DEADLINE_MS / 1000}s`);
  await attachWs(pageUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));

  const mountDeadline = Date.now() + 30_000;
  while (Date.now() < mountDeadline) {
    if (await evalJs(`typeof window.__mountVaultNoStorage === 'function'`)) return;
    await sleep(300);
  }
  throw new Error('Vault NO_STORAGE harness did not become available within 30s');
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-vault-nostorage-a11y-harness',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1000,
    height: 750,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'harness.html'));
});
`, 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), `<!doctype html>
<meta charset="utf-8">
<title>Vault NO_STORAGE accessibility harness</title>
<link rel="stylesheet" href="./styles.css">
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');
  fs.copyFileSync(
    path.join(REPO, 'apps/desktop/src/renderer/styles.css'),
    path.join(tmpDir, 'styles.css'),
  );
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'vault-nostorage-accessibility-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  fs.rmSync(path.join(USER_DATA_DIR, 'DevToolsActivePort'), { force: true });
  child = spawn(ELECTRON, [
    tmpDir,
    '--no-sandbox',
    '--remote-debugging-port=0',
    `--user-data-dir=${USER_DATA_DIR}`,
  ], {
    cwd: tmpDir,
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => {});
  await connectCdp();
}

function waitForProcessExit(proc, timeoutMs) {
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
    // Cover a process exit observed between the initial check and listener setup.
    if (proc.exitCode !== null || proc.signalCode !== null) onExit();
  });
}

async function quitApp() {
  if (ws) {
    try { ws.close(); } catch { /* already closed */ }
    ws = null;
  }
  pending.clear();
  if (!child) return;
  const proc = child;
  child = null;
  if (proc.exitCode !== null || proc.signalCode !== null) return;
  proc.kill('SIGTERM');
  if (await waitForProcessExit(proc, 5_000)) return;
  proc.kill('SIGKILL');
  const forceExited = await waitForProcessExit(proc, 5_000);
  assert.equal(forceExited, true, 'Electron harness process must exit after SIGKILL');
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let lastValue = null;
  while (Date.now() < deadline) {
    try {
      lastValue = await evalJs(expression);
      if (lastValue) return lastValue;
    } catch {
      // A React commit may still be pending.
    }
    await sleep(200);
  }
  throw new Error(`timed out waiting for ${label}; last value: ${JSON.stringify(lastValue)}`);
}

test.before(async () => {
  if (!hasDisplay) return;
  await launchHarness();
});

test.after(async () => {
  try {
    await quitApp();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\\n')}`);
  }
});

test('renderer: Vault NO_STORAGE loading, error and retry states expose accessible semantics', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountVaultNoStorage('loading')`), true);
  await waitFor(`document.querySelector('[data-testid="nostorage-loading"]') !== null`, 10_000, 'Vault policy loading state');

  const loading = await evalJs(`(() => {
    const status = document.querySelector('[data-testid="nostorage-loading"]');
    const toggle = document.querySelector('input[type="checkbox"]');
    return {
      role: status?.getAttribute('role') ?? null,
      live: status?.getAttribute('aria-live') ?? null,
      atomic: status?.getAttribute('aria-atomic') ?? null,
      disabled: toggle?.disabled ?? null,
      label: toggle?.labels?.[0]?.textContent?.trim() ?? '',
    };
  })()`);
  assert.deepEqual(loading, {
    role: 'status',
    live: 'polite',
    atomic: 'true',
    disabled: true,
    label: 'settings.vaultNoStorageLabel',
  });

  assert.equal(await evalJs(`window.__mountVaultNoStorage('ready')`), true);
  await waitFor(`document.querySelector('[data-testid="nostorage-loading"]') === null`, 10_000, 'Vault policy ready state');
  const ready = await evalJs(`(() => {
    const toggle = document.querySelector('input[type="checkbox"]');
    return { disabled: toggle?.disabled ?? null, label: toggle?.labels?.[0]?.textContent?.trim() ?? '' };
  })()`);
  assert.equal(ready.disabled, false, 'the policy toggle is available only after loading completes');
  assert.equal(ready.label, 'settings.vaultNoStorageLabel', 'the checkbox keeps its visible label');

  assert.equal(await evalJs(`window.__mountVaultNoStorage('error')`), true);
  await waitFor(`document.querySelector('[data-testid="nostorage-error"]') !== null`, 10_000, 'Vault policy error state');
  const error = await evalJs(`(() => {
    const message = document.querySelector('[data-testid="nostorage-error"]');
    const retry = document.querySelector('[data-testid="nostorage-retry"]');
    const toggle = document.querySelector('input[type="checkbox"]');
    return {
      role: message?.getAttribute('role') ?? null,
      atomic: message?.getAttribute('aria-atomic') ?? null,
      text: message?.textContent?.trim() ?? '',
      id: message?.id ?? '',
      retryDescription: retry?.getAttribute('aria-describedby') ?? null,
      toggleDescription: toggle?.getAttribute('aria-describedby') ?? null,
      toggleDisabled: toggle?.disabled ?? null,
      retryDisabled: retry?.disabled ?? null,
    };
  })()`);
  assert.equal(error.role, 'alert', 'Vault policy failures are announced assertively');
  assert.equal(error.atomic, 'true', 'the complete error is announced as one update');
  assert.equal(error.text, 'Vault NO_STORAGE status could not be verified.');
  assert.equal(error.id, 'nostorage-error-message');
  assert.equal(error.retryDescription, error.id, 'the retry action is associated with its failure');
  assert.equal(error.toggleDescription, error.id, 'the disabled toggle explains why it cannot be changed');
  assert.equal(error.toggleDisabled, true, 'unknown Vault policy must keep the toggle disabled');
  assert.equal(error.retryDisabled, false, 'the retry action remains available');

  await evalJs(`document.querySelector('[data-testid="nostorage-retry"]').click()`);
  assert.equal(await evalJs('window.__vaultRetryCount'), 1, 'retry invokes the supplied Vault reload handler');
});
