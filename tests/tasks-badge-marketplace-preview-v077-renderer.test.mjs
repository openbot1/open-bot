/**
 * Renderer test for v0.77 — tasks toggle badge (UI parity §3.7) +
 * marketplace preview (UI parity §3.7).
 *
 * Mounts the real TasksToggleButton + AgentMarketplaceView in a REAL
 * Electron renderer (Chromium) under xvfb, with a mocked
 * `window.openBot` (see
 * tests/fixtures/tasks-badge-marketplace-preview-v077-harness.tsx):
 *   badge-2:   runningCount 2 -> the toggle shows a badge "2".
 *   badge-0:   runningCount 0 -> no badge element at all.
 *   preview-template: "Xem trước" on the template card opens a modal
 *     with the full system prompt; "Dùng mẫu" inside installs the bot.
 *   preview-published: "Xem trước" on the published card shows
 *     author/installs; "Đóng" closes the modal without installing.
 *
 * Fails on any uncaught renderer exception.
 * Skips when there is no DISPLAY — same convention as the other
 * smoke tests.
 *
 * Run: xvfb-run -a node --test tests/tasks-badge-marketplace-preview-v077-renderer.test.mjs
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
import { readDevToolsPort } from './cdp-active-port.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const JS_TIMEOUT_MS = 15000;

const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-badge-preview-v077-'));
const bundlePath = path.join(tmpDir, 'bundle.js');
const cdpUserDataDir = path.join(tmpDir, 'electron-cdp-profile');

let child = null;
let childSpawnError = null;
let childExit = null;
let childStderr = '';
let cdpPort = null;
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

async function captureMarketplacePreviewEvidence() {
  if (process.env.OPENBOT_MARKETPLACE_EVIDENCE !== '1') return;
  const revision = process.env.OPENBOT_EVIDENCE_HEAD_SHA;
  assert.match(revision ?? '', /^[0-9a-f]{40}$/, 'screenshot evidence is bound to the exact PR head');
  const output = path.join(REPO, 'artifacts', 'ui-acceptance', 'marketplace-preview');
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
  await capture(1440, 900, false, 'marketplace-desktop-1440x900.png');
  await capture(390, 844, true, 'marketplace-mobile-390x844.png');
  await cdpCall('Emulation.clearDeviceMetricsOverride');
  fs.writeFileSync(path.join(output, 'marketplace-evidence.json'), JSON.stringify({
    revision,
    runtime: 'real Electron / Chromium DevTools Protocol',
    state: 'MarketplacePreview',
    screenshots: ['marketplace-desktop-1440x900.png', 'marketplace-mobile-390x844.png'],
    viewports: [{ width: 1440, height: 900 }, { width: 390, height: 844 }],
  }, null, 2) + '\n');
}

function attachWs(pageUrl) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(pageUrl);
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP websocket failed to open'));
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
    const port = cdpPort ?? readDevToolsPort(cdpUserDataDir);
    if (port === null) {
      lastFetchError = 'DevToolsActivePort not published yet';
    } else {
      cdpPort = port;
      try {
        const response = await fetch('http://127.0.0.1:' + port + '/json/list');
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
      } catch (error) {
        lastFetchError = error.name + ': ' + error.message;
      }
    }
    await sleep(500);
  }
  if (!pageUrl) {
    const exit = childExit ? JSON.stringify(childExit) : 'still-running';
    const stderrTail = childStderr.trim().slice(-3000) || '<empty>';
    throw new Error(
      'CDP page target (harness.html) did not appear in ' + (CDP_DEADLINE_MS / 1000) + 's; ' +
      'port=' + (cdpPort ?? 'not-published') + '; pid=' + (child?.pid ?? 'unknown') + '; ' +
      'spawnError=' + (childSpawnError ?? 'none') + '; exit=' + exit + '; ' +
      'lastFetchError=' + (lastFetchError ?? 'none') + '; ' +
      'targets=' + JSON.stringify(lastTargets) + '; stderrTail=' + stderrTail,
    );
  }
  await attachWs(pageUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
  const mountDeadline = Date.now() + 30_000;
  while (Date.now() < mountDeadline) {
    const ok = await evalJs(`typeof window.__mountTasksToggle === 'function' && typeof window.__mountMarketplace === 'function'`);
    if (ok) return;
    await sleep(500);
  }
  throw new Error('harness did not expose mount functions within 30s');
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-v077-harness', private: true, version: '0.0.0', main: 'main.js',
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
<title>BadgePreview v0.77 harness</title>
<style>${productionStyles}</style>
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'tasks-badge-marketplace-preview-v077-harness.tsx')],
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
  cdpPort = null;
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

function waitForExit(proc, timeoutMs) {
  if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      proc.removeListener('exit', onExit);
      resolve(false);
    }, timeoutMs);
    proc.once('exit', onExit);
    if (proc.exitCode !== null || proc.signalCode !== null) onExit();
  });
}

function signalAppProcessTree(proc, signal) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null || !proc.pid) return;
  try {
    if (process.platform === 'win32') process.kill(proc.pid, signal);
    else process.kill(-proc.pid, signal);
  } catch {
    try { proc.kill(signal); } catch { /* process may already be gone */ }
  }
}

async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  pending.clear();
  if (!child) return;
  const proc = child;
  child = null;
  signalAppProcessTree(proc, 'SIGTERM');
  if (!(await waitForExit(proc, 5_000))) {
    signalAppProcessTree(proc, 'SIGKILL');
    await waitForExit(proc, 5_000);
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
const clickButton = (text) => `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled); if (!b) return false; b.click(); return true; })()`;
// Nth button with exactly this label (0-based) — the preview buttons
// share one label across template + published cards.
const clickNthButton = (text, n) => `(() => { const bs = [...document.querySelectorAll('button')].filter((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled); if (bs.length <= ${n}) return false; bs[${n}].click(); return true; })()`;

test.before(async () => {
  if (!hasDisplay) return;
  await launchHarness();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\n')}`);
});

test('renderer: tasks toggle shows a running badge with the count', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountTasksToggle(2)`), true, 'mounting toggle with 2 running');
  await waitFor(bodyHas('Nhiệm vụ & routine'), 10_000, 'toggle to render');
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="tasks-running-badge"]')?.textContent`),
    '2',
    'badge shows 2',
  );
  assert.equal(await evalJs(`window.__mountTasksToggle(0)`), true, 'mounting toggle with 0 running');
  await waitFor(bodyHas('Nhiệm vụ & routine'), 10_000, 'toggle to re-render');
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="tasks-running-badge"]')`),
    null,
    'no badge when nothing runs',
  );
});

test('renderer: Marketplace announces initial loading and keeps feedback live regions mounted', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMarketplaceDelayed()`), true, 'mounting Marketplace with its first load held pending');
  await waitFor(
    `document.querySelector('[data-testid="agent-marketplace-status"]')?.textContent.includes('Đang tải…')`,
    10_000,
    'the initial loading state to be announced',
  );
  assert.equal(
    await evalJs(`(() => {
      const status = document.querySelector('[data-testid="agent-marketplace-status"]');
      const error = document.querySelector('[data-testid="agent-marketplace-error"]');
      if (!status || status.getAttribute('role') !== 'status' || status.getAttribute('aria-live') !== 'polite' || status.getAttribute('aria-atomic') !== 'true') return false;
      if (!error || error.getAttribute('role') !== 'alert' || error.getAttribute('aria-live') !== 'assertive' || error.getAttribute('aria-atomic') !== 'true') return false;
      window.__marketplaceLoadingStatusNode = status;
      window.__marketplaceLoadingErrorNode = error;
      return !document.body.innerText.includes('Mẫu code');
    })()`),
    true,
    'status and error live regions are mounted before the catalogue resolves',
  );
  assert.equal(await evalJs(`window.__settleMarketplaceLoad()`), true, 'releasing the deferred catalogue response');
  await waitFor(bodyHas('Mẫu code'), 10_000, 'catalogue to render after loading');
  assert.equal(
    await evalJs(`(() => {
      const status = document.querySelector('[data-testid="agent-marketplace-status"]');
      const error = document.querySelector('[data-testid="agent-marketplace-error"]');
      return status === window.__marketplaceLoadingStatusNode &&
        error === window.__marketplaceLoadingErrorNode &&
        status?.textContent.trim() === '' &&
        status?.getAttribute('role') === 'status' &&
        error?.getAttribute('role') === 'alert';
    })()`),
    true,
    'the same status and error nodes remain mounted after the load completes',
  );
});

test('renderer: marketplace preview shows the template system prompt, install from preview works', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMarketplace()`), true, 'mounting marketplace');
  await waitFor(bodyHas('Mẫu code'), 10_000, 'templates to load');
  assert.equal(
    await evalJs(`document.querySelector('.card h3 .badge')?.textContent.trim()`),
    'Lập trình',
    'built-in code category resolves through the active Vietnamese locale',
  );
  assert.equal(await evalJs(clickNthButton('Xem trước', 0)), true, 'opening template preview');
  await waitFor(bodyHas('Bạn là trợ lý viết code.'), 10_000, 'system prompt in preview');
  assert.equal(
    await evalJs(`!!document.querySelector('[data-testid="marketplace-preview"]')`),
    true,
    'preview modal is open',
  );
  assert.equal(
    await evalJs(`(() => { const b = document.querySelector('[data-testid="marketplace-preview-action"]'); if (!b) return false; b.click(); return true; })()`),
    true,
    'installing from preview',
  );
  const installed = await waitFor(`window.__installedBot`, 10_000, 'bot installed from preview');
  assert.equal(installed.name, 'Mẫu code');
  assert.equal(
    await evalJs(`!!document.querySelector('[data-testid="marketplace-preview"]')`),
    false,
    'preview closes after install',
  );
});

test('renderer: marketplace preview of a published entry shows author/installs, close installs nothing', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMarketplace()`), true, 'mounting marketplace');
  await waitFor(bodyHas('Bot đã chia sẻ'), 10_000, 'published list to load');
  assert.equal(await evalJs(clickNthButton('Xem trước', 1)), true, 'opening published preview');
  await waitFor(bodyHas('Bạn là bot chia sẻ.'), 10_000, 'published system prompt in preview');
  assert.equal(await evalJs(bodyHas('alice')), true, 'author shown in preview');
  assert.equal(await evalJs(clickButton('Đóng')), true, 'closing preview');
  await waitFor(`!document.querySelector('[data-testid="marketplace-preview"]')`, 10_000, 'preview closed');
  assert.equal(await evalJs(`window.__installedBot`), null, 'nothing installed from a closed preview');
});

test('renderer: marketplace preview shows a named modal, contains keyboard focus and supports install', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMarketplace()`), true, 'mounting marketplace');
  await waitFor(bodyHas('Mẫu code'), 10_000, 'templates to load');
  assert.equal(
    await evalJs(`(() => {
      const b = [...document.querySelectorAll('button')].filter((x) => x.textContent.trim() === 'Xem trước')[0];
      if (!b) return false;
      window.__previewOpener = b;
      b.focus();
      b.click();
      return true;
    })()`),
    true,
    'opening template preview from a focused trigger',
  );
  await waitFor(bodyHas('Bạn là trợ lý viết code.'), 10_000, 'system prompt in preview');
  assert.equal(
    await evalJs(`(() => {
      const dialog = document.querySelector('[data-testid="marketplace-preview"]');
      const labelId = dialog?.getAttribute('aria-labelledby');
      return dialog?.getAttribute('aria-modal') === 'true'
        && !!labelId
        && document.getElementById(labelId)?.textContent === 'Mẫu code';
    })()`),
    true,
    'preview exposes a named modal dialog',
  );
  assert.equal(
    await evalJs(`document.activeElement?.getAttribute('data-testid')`),
    'marketplace-preview-close',
    'initial focus moves to Close',
  );
  await captureMarketplacePreviewEvidence();
  assert.equal(
    await evalJs(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); return document.activeElement?.getAttribute('data-testid'); })()`),
    'marketplace-preview-action',
    'Tab advances to the primary action',
  );
  assert.equal(
    await evalJs(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); return document.activeElement?.getAttribute('data-testid'); })()`),
    'marketplace-preview-close',
    'Tab wraps to Close',
  );
  assert.equal(
    await evalJs(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })); return document.activeElement?.getAttribute('data-testid'); })()`),
    'marketplace-preview-action',
    'Shift+Tab wraps to the primary action',
  );
  assert.equal(await evalJs(`(() => {
    const dialog = document.querySelector('[data-testid="marketplace-preview"]');
    const close = dialog?.querySelector('[data-testid="marketplace-preview-close"]');
    if (!dialog || !close) return false;
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') event.preventDefault();
    }, { once: true });
    close.focus();
    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    const dispatched = close.dispatchEvent(event);
    return !dispatched && event.defaultPrevented && document.activeElement === close;
  })()`), true, 'a nested keyboard owner can consume Tab before the marketplace preview trap');

  assert.equal(await evalJs(`(() => {
    const dialog = document.querySelector('[data-testid="marketplace-preview"]');
    const close = dialog?.querySelector('[data-testid="marketplace-preview-close"]');
    if (!dialog || !close) return false;
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') event.preventDefault();
    }, { once: true });
    close.focus();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    const dispatched = close.dispatchEvent(event);
    return !dispatched && event.defaultPrevented &&
      document.querySelector('[data-testid="marketplace-preview"]') === dialog &&
      document.activeElement === close;
  })()`), true, 'a nested owner can consume Escape without closing the marketplace preview');

  assert.equal(await evalJs(`(() => {
    const dialog = document.querySelector('[data-testid="marketplace-preview"]');
    const close = dialog?.querySelector('[data-testid="marketplace-preview-close"]');
    if (!dialog || !close) return false;
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') event.stopPropagation();
    }, { once: true });
    close.focus();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    const dispatched = close.dispatchEvent(event);
    return dispatched && !event.defaultPrevented &&
      document.querySelector('[data-testid="marketplace-preview"]') === dialog &&
      document.activeElement === close;
  })()`), true, 'a nested owner can stop Escape propagation without closing the marketplace preview');

  await evalJs(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
  await waitFor(`!document.querySelector('[data-testid="marketplace-preview"]')`, 10_000, 'preview closed with Escape');
  assert.equal(
    await evalJs(`document.activeElement === window.__previewOpener`),
    true,
    'Escape restores focus to the exact Preview trigger',
  );
  assert.equal(await evalJs(clickNthButton('Xem trước', 0)), true, 'reopening template preview');
  await waitFor(bodyHas('Bạn là trợ lý viết code.'), 10_000, 'system prompt in reopened preview');
  assert.equal(
    await evalJs(`(() => { const b = document.querySelector('[data-testid="marketplace-preview-action"]'); if (!b) return false; b.click(); return true; })()`),
    true,
    'installing from preview',
  );
  const installed = await waitFor(`window.__installedBot`, 10_000, 'bot installed from preview');
  assert.equal(installed.name, 'Mẫu code');
  assert.equal(
    await evalJs(`!!document.querySelector('[data-testid="marketplace-preview"]')`),
    false,
    'preview closes after install',
  );
});

test('renderer: marketplace published preview restores focus and has an unavailable-opener fallback', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMarketplace()`), true, 'mounting marketplace');
  await waitFor(bodyHas('Bot đã chia sẻ'), 10_000, 'published list to load');
  assert.equal(
    await evalJs(`(() => {
      const bs = [...document.querySelectorAll('button')].filter((x) => x.textContent.trim() === 'Xem trước');
      const b = bs[1];
      if (!b) return false;
      window.__previewOpener = b;
      b.focus();
      b.click();
      return true;
    })()`),
    true,
    'opening published preview from a focused trigger',
  );
  await waitFor(bodyHas('Bạn là bot chia sẻ.'), 10_000, 'published system prompt in preview');
  assert.equal(await evalJs(bodyHas('alice')), true, 'author shown in preview');
  assert.equal(
    await evalJs(`document.activeElement?.getAttribute('data-testid')`),
    'marketplace-preview-close',
    'published preview moves focus to Close',
  );
  assert.equal(await evalJs(clickButton('Đóng')), true, 'closing preview');
  await waitFor(`!document.querySelector('[data-testid="marketplace-preview"]')`, 10_000, 'preview closed');
  assert.equal(
    await evalJs(`document.activeElement === window.__previewOpener`),
    true,
    'Close restores focus to the published Preview trigger',
  );
  assert.equal(await evalJs(`(() => {
    const opener = window.__previewOpener;
    if (!opener || opener.disabled) return false;
    opener.click();
    return true;
  })()`), true, 'reopening the published preview');
  await waitFor(`!!document.querySelector('[data-testid="marketplace-preview"]')`, 10_000, 'published preview to reopen');
  assert.equal(await evalJs(`(() => { window.__previewOpener.disabled = true; window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return true; })()`), true, 'disabling opener before closing with Escape');
  await waitFor(`!document.querySelector('[data-testid="marketplace-preview"]') && document.activeElement?.dataset.testid === 'marketplace-view-back'`, 10_000, 'focus to fall back to persistent Marketplace Back action');
  await evalJs(`window.__previewOpener.disabled = false`);
  assert.equal(await evalJs(`window.__installedBot`), null, 'nothing installed from a closed preview');
});


test('renderer: published install announces success through the same persistently mounted status live region', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMarketplace()`), true, 'mounting marketplace');
  await waitFor(bodyHas('Bot đã chia sẻ'), 10_000, 'published list to load');
  assert.equal(
    await evalJs(`(() => {
      const status = document.querySelector('[data-testid="agent-marketplace-status"]');
      if (!status || status.getAttribute('role') !== 'status' || status.getAttribute('aria-live') !== 'polite') return false;
      if (status.textContent.trim() !== '') return false;
      window.__marketplaceStatusBeforeInstall = status;
      return true;
    })()`),
    true,
    'an empty polite status live region is already mounted before an operation',
  );
  assert.equal(await evalJs(clickButton('Cài đặt')), true, 'installing the published Marketplace entry');
  await waitFor(
    `document.querySelector('[data-testid="agent-marketplace-status"]')?.textContent.includes('Đã cài bot')`,
    10_000,
    'successful installation notice to be announced',
  );
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="agent-marketplace-status"]') === window.__marketplaceStatusBeforeInstall`),
    true,
    'the same status node remains mounted across the catalogue refresh and notice update',
  );
  assert.equal(
    await evalJs(`(() => { const n = document.querySelector('[data-testid="agent-marketplace-status"]'); return n?.getAttribute('role') === 'status' && n?.getAttribute('aria-live') === 'polite'; })()`),
    true,
    'the updated message remains in the polite status live region',
  );
});
