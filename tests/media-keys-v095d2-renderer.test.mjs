/**
 * Renderer test for v0.95 (Team D2) — MediaKeysSection: Settings →
 * Media keys (provider list, save/clear flows, load error).
 *
 * Mounts the real MediaKeysSection in a REAL Electron renderer
 * (Chromium) under xvfb, with a mocked `window.openBot` (see
 * tests/fixtures/media-keys-v095d2-harness.tsx):
 *   loaded:     7 providers; openai configured (suffix 4444), the
 *               other 6 missing; saving a typed fake key for gemini
 *               shows its suffix and clears the input; clearing the
 *               openai key flips it back to missing. The full fake
 *               key never appears in the page text.
 *   load-fails: getMediaKeyStatus rejects -> the load error, no crash.
 *
 * Fails on any uncaught renderer exception.
 * Skips when there is no DISPLAY — same convention as the other
 * smoke tests.
 *
 * Run: xvfb-run -a node --test tests/media-keys-v095d2-renderer.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { processGroupExists, signalAppProcessTree as signalHarnessProcessTree, waitForExit, waitForProcessGroupExit } from './process-tree.mjs';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';
import { readDevToolsPort } from '../scripts/ci/read-devtools-active-port.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const JS_TIMEOUT_MS = 15000;

const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-media-keys-v095d2-'));
const bundlePath = path.join(tmpDir, 'bundle.js');
const cdpUserDataDir = path.join(tmpDir, 'electron-profile');

let child = null;
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];
let childSpawnError = null;
let childExit = null;
let childStderr = '';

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
    ws.onclose = () => {
      for (const [id, handler] of pending) {
        handler({ error: { message: 'CDP websocket closed before Media Keys evaluation completed (' + id + ')' } });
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
  let cdpPort = null;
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
            ? list.find((target) => target.type === 'page' && target.url.includes('harness.html'))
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
    const stderrTail = childStderr.trim().slice(-3000) || '<empty>';
    throw new Error(
      'CDP page target (harness.html) did not appear in ' + (CDP_DEADLINE_MS / 1000) + 's; ' +
      'port=' + (cdpPort ?? 'not-published') + '; pid=' + (child?.pid ?? 'unknown') +
      '; child=' + (childSpawnError ?? exit) +
      '; lastFetch=' + (lastFetchError ?? '<none>') +
      '; targets=' + JSON.stringify(lastTargets) +
      '; stderr=' + stderrTail,
    );
  }

  await attachWs(pageUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
  const mountDeadline = Date.now() + 30_000;
  while (Date.now() < mountDeadline) {
    const ok = await evalJs(`typeof window.__mountMediaKeys === 'function'`);
    if (ok) return;
    await sleep(500);
  }
  throw new Error('harness did not expose __mountMediaKeys within 30s');
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-v095d2-media-keys-harness', private: true, version: '0.0.0', main: 'main.js',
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
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), `<!doctype html>
<meta charset="utf-8">
<title>MediaKeysSection v0.95d2 harness</title>
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'media-keys-v095d2-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  fs.mkdirSync(cdpUserDataDir, { recursive: true });
  fs.rmSync(path.join(cdpUserDataDir, 'DevToolsActivePort'), { force: true });
  childSpawnError = null;
  childExit = null;
  childStderr = '';
  child = spawn(ELECTRON, [
    tmpDir,
    '--no-sandbox',
    '--remote-debugging-port=0',
    '--user-data-dir=' + cdpUserDataDir,
  ], {
    cwd: tmpDir,
    detached: process.platform !== 'win32',
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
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
    handler({ error: { message: 'CDP session closed during Media Keys teardown (' + id + ')' } });
  }
  pending.clear();
  if (!child) return;
  const proc = child;
  child = null;
  const pid = proc.pid;
  signalHarnessProcessTree(proc, 'SIGTERM');
  const [leaderExited, groupExited] = await Promise.all([
    waitForExit(proc, 5_000),
    waitForProcessGroupExit(pid, 5_000),
  ]);
  if (!leaderExited || !groupExited) {
    signalHarnessProcessTree(proc, 'SIGKILL');
    const [leaderKilled, groupKilled] = await Promise.all([
      waitForExit(proc, 5_000),
      waitForProcessGroupExit(pid, 5_000),
    ]);
    if (!leaderKilled || !groupKilled) {
      throw new Error('Media Keys Electron process tree did not exit after SIGTERM/SIGKILL; ' +
        'pid=' + (pid ?? 'unknown') + '; leaderExitCode=' + proc.exitCode +
        '; leaderSignal=' + proc.signalCode + '; groupStillExists=' + processGroupExists(pid));
    }
  }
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

const bodyHas = (text) => `document.body.textContent.includes(${JSON.stringify(text)})`;
const clickTestId = (testId) => `(() => { const el = document.querySelector('[data-testid=${JSON.stringify(testId)}]'); if (!el || el.disabled) return false; el.click(); return true; })()`;
// Type into a React controlled input (direct .value assignment alone
// does not fire React's onChange — use the native setter + input event).
const typeInto = (testId, value) => `(() => {
  const el = document.querySelector('[data-testid=${JSON.stringify(testId)}]');
  if (!el) return false;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(el, ${JSON.stringify(value)});
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return el.value === ${JSON.stringify(value)};
})()`;

test.before(async () => {
  if (!hasDisplay) return;
  await launchHarness();
});

test.after(async () => {
  let teardownComplete = false;
  try {
    await quitApp();
    teardownComplete = true;
  } finally {
    if (teardownComplete) fs.rmSync(tmpDir, { recursive: true, force: true });
    else console.error('[media-keys Electron] preserving temporary profile because process-group teardown did not complete: ' + tmpDir);
  }
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\\n')}`);
});

test('renderer: 7 providers render, configured shows suffix only, missing shows the hint', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMediaKeys('loaded')`), true, 'mounting MediaKeysSection loaded');
  await waitFor(bodyHas('Khóa media'), 10_000, 'section title to load');
  await waitFor(`!!document.querySelector('[data-testid="media-key-status-openai"]')`, 10_000, 'provider rows to load');
  for (const provider of ['openai', 'gemini']) {
    assert.equal(
      await evalJs(`(() => {
        const el = document.querySelector('[data-testid="media-key-status-${provider}"]');
        return el?.getAttribute('role') === 'status' &&
          el.getAttribute('aria-live') === 'polite' &&
          el.getAttribute('aria-atomic') === 'true';
      })()`),
      true,
      `${provider} configured/missing state is a polite atomic live region`,
    );
  }
  for (const name of ['OpenAI', 'Gemini', 'Stability AI', 'Replicate', 'Runway', 'Luma', 'Pika']) {
    assert.equal(await evalJs(bodyHas(name)), true, `${name} must be listed`);
  }
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="media-key-status-openai"]').textContent`),
    'Đã lưu khóa (…4444)',
    'openai shows the saved suffix, not the full key',
  );
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="media-key-status-gemini"]').textContent`),
    'Chưa có khóa — chưa tạo được ảnh/video bằng provider này.',
    'gemini shows the missing state',
  );
  assert.equal(await evalJs(bodyHas('sk-fake')), false, 'no full fake key may appear in the page');
  assert.equal(await evalJs(bodyHas('4444')), true, 'the suffix is visible');
});

test('renderer: save a typed key shows its suffix and clears the input', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMediaKeys('loaded')`), true, 'mounting MediaKeysSection loaded');
  await waitFor(bodyHas('Khóa media'), 10_000, 'section title to load');
  await waitFor(`!!document.querySelector('[data-testid="media-key-input-gemini"]')`, 10_000, 'provider rows to load');
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="media-key-save-gemini"]').disabled`),
    true,
    'save is disabled with an empty input',
  );
  assert.equal(await evalJs(typeInto('media-key-input-gemini', 'AIzaFake-test-7777')), true, 'typing the fake key');
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="media-key-save-gemini"]').disabled`),
    false,
    'save is enabled once typed',
  );
  assert.equal(await evalJs(clickTestId('media-key-save-gemini')), true, 'clicking save on gemini');
  await waitFor(
    `document.querySelector('[data-testid="media-key-status-gemini"]').textContent.includes('7777')`,
    10_000,
    'gemini status to show the new suffix',
  );
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="media-key-input-gemini"]').value`),
    '',
    'the input is cleared after a successful save',
  );
  assert.equal(await evalJs(bodyHas('AIzaFake-test-7777')), false, 'the full typed key never appears');
});

test('renderer: save failure is an assertive alert and redacts credential details', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMediaKeys('save-fails')`), true, 'mounting MediaKeysSection save-fails');
  await waitFor(`!!document.querySelector('[data-testid="media-key-input-gemini"]')`, 10_000, 'provider rows to load');
  assert.equal(await evalJs(typeInto('media-key-input-gemini', 'AIzaFake-test-7777')), true, 'typing the fake key');
  assert.equal(await evalJs(clickTestId('media-key-save-gemini')), true, 'clicking save on gemini');
  await waitFor(`!!document.querySelector('[data-testid="media-keys-error"]')`, 10_000, 'save error to appear');
  assert.equal(
    await evalJs(`(() => {
      const el = document.querySelector('[data-testid="media-keys-error"]');
      return el?.getAttribute('role') === 'alert' &&
        el.getAttribute('aria-live') === 'assertive' &&
        el.getAttribute('aria-atomic') === 'true';
    })()`),
    true,
    'save failure is an assertive atomic alert',
  );
  assert.equal(await evalJs(bodyHas('INLINE_MEDIA_SAVE_SECRET')), false, 'raw provider credentials never appear');
  assert.equal(await evalJs(bodyHas('api_key=')), false, 'credential fields are redacted');
});

test('renderer: clear failure is an assertive alert and redacts credential details', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMediaKeys('clear-fails')`), true, 'mounting MediaKeysSection clear-fails');
  await waitFor(`!!document.querySelector('[data-testid="media-key-clear-openai"]')`, 10_000, 'configured provider to load');
  assert.equal(await evalJs(clickTestId('media-key-clear-openai')), true, 'clicking clear on openai');
  await waitFor(`!!document.querySelector('[data-testid="media-keys-error"]')`, 10_000, 'clear error to appear');
  assert.equal(
    await evalJs(`(() => {
      const el = document.querySelector('[data-testid="media-keys-error"]');
      return el?.getAttribute('role') === 'alert' &&
        el.getAttribute('aria-live') === 'assertive' &&
        el.getAttribute('aria-atomic') === 'true';
    })()`),
    true,
    'clear failure is an assertive atomic alert',
  );
  assert.equal(await evalJs(bodyHas('INLINE_MEDIA_CLEAR_SECRET')), false, 'raw deletion details never appear');
  assert.equal(await evalJs(bodyHas('token=')), false, 'credential fields are redacted');
});

test('renderer: clear removes the configured key and flips it back to missing', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMediaKeys('loaded')`), true, 'mounting MediaKeysSection loaded');
  await waitFor(bodyHas('Khóa media'), 10_000, 'section title to load');
  await waitFor(`!!document.querySelector('[data-testid="media-key-clear-openai"]')`, 10_000, 'provider rows to load');
  assert.equal(await evalJs(clickTestId('media-key-clear-openai')), true, 'clicking clear on openai');
  await waitFor(
    `document.querySelector('[data-testid="media-key-status-openai"]').textContent.includes('Chưa có khóa')`,
    10_000,
    'openai status to flip back to missing',
  );
  assert.equal(
    await evalJs(`!!document.querySelector('[data-testid="media-key-clear-openai"]')`),
    false,
    'the clear button disappears once the key is gone',
  );
});

test('renderer: load failure shows the load error and does not crash', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMediaKeys('load-fails')`), true, 'mounting MediaKeysSection load-fails');
  // The section shows the generic load error (not the raw IPC message).
  await waitFor(bodyHas('Không tải được khóa media.'), 10_000, 'load error to appear');
  assert.equal(
    await evalJs(`(() => {
      const el = document.querySelector('[data-testid="media-keys-error"]');
      return el?.getAttribute('role') === 'alert' &&
        el.getAttribute('aria-live') === 'assertive' &&
        el.getAttribute('aria-atomic') === 'true';
    })()`),
    true,
    'load failure is exposed as an assertive atomic alert',
  );
  assert.equal(
    await evalJs(`document.querySelectorAll('[data-testid^="media-key-input-"]').length`),
    0,
    'no provider inputs on load failure',
  );
});
