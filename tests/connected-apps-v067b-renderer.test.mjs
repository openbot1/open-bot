/**
 * Renderer test for v0.67b — Connected apps loading / empty / error
 * states with a mocked `window.openBot`, in a REAL Electron renderer
 * (Chromium) under xvfb.
 *
 * The test bundles tests/fixtures/connected-apps-v067b-harness.tsx
 * with esbuild, serves it from a minimal Electron harness app in a
 * temp dir (no main process, no preload — the mock IS `window.openBot`),
 * and mounts the real `ConnectedAppsView` once per scenario:
 *
 *   apps:     loading | loaded (2 apps) | empty | error + retry
 *   composio: loading | empty | error + retry
 *
 * The retry cases reject on the first IPC call and answer on the
 * second, so clicking the retry button must turn the error into the
 * loaded state. Fails on any uncaught renderer exception.
 *
 * Skips when there is no DISPLAY — same convention as the other
 * smoke tests.
 *
 * Run: xvfb-run -a node --test tests/connected-apps-v067b-renderer.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { processGroupExists, signalAppProcessTree, waitForExit, waitForProcessGroupExit } from './process-tree.mjs';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';
import { readDevToolsPort } from './cdp-active-port.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
// A cold Chromium renderer can be scheduled out under the full eight-shard suite.
// Keep normal CDP calls below the shared 120s bootstrap deadline, but avoid
// treating 15s of CPU contention as a renderer failure.
const JS_TIMEOUT_MS = 30_000;

const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-connected-apps-v067b-'));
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

function evalJs(expression, timeoutMs = JS_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const socket = ws;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      reject(new Error('CDP page websocket is not open'));
      return;
    }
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
    try {
      socket.send(JSON.stringify({
        id,
        method: 'Runtime.evaluate',
        params: { expression, awaitPromise: true, returnByValue: true },
      }));
    } catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(error);
    }
  });
}

async function cdpCall(method, params = {}) {
  const socket = ws;
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    throw new Error('CDP page websocket is not open');
  }
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP command timed out: ${method}`));
    }, 15_000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP ${method}: ${message.error.message ?? JSON.stringify(message.error)}`));
      resolve(message.result ?? {});
    });
    try {
      socket.send(JSON.stringify({ id, method, params }));
    } catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(error);
    }
  });
}

function attachWs(pageUrl) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(pageUrl);
    ws = socket;
    let opened = false;
    socket.onopen = () => {
      opened = true;
      resolve();
    };
    socket.onerror = () => {
      if (!opened) reject(new Error('CDP websocket failed to open'));
    };
    socket.onclose = () => {
      if (ws === socket) ws = null;
      const childState = childExit ? JSON.stringify(childExit) : 'still-running';
      const stderrTail = childStderr.trim().slice(-2000) || '<empty>';
      for (const [id, handler] of pending) {
        handler({ error: { message:
          'CDP websocket closed before evaluation completed (' + id + '); child=' +
          childState + '; stderrTail=' + stderrTail } });
      }
      pending.clear();
      if (!opened) reject(new Error('CDP page websocket closed before opening'));
    };
    socket.onmessage = (ev) => {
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
  let lastTargets = [];
  let lastFetchError = null;
  let lastConnectionError = null;

  // Chromium may publish a provisional page target and then close its first
  // DevTools websocket while the renderer process is still starting. Keep
  // rediscovering the current target and reconnecting until the real harness
  // mount function responds; a timeout still fails the job.
  while (Date.now() < deadline) {
    if (childSpawnError || childExit) break;
    const port = cdpPort ?? readDevToolsPort(cdpUserDataDir, undefined, childStderr);
    if (port === null) {
      lastFetchError = 'DevToolsActivePort not published yet';
      await sleep(400);
      continue;
    }
    cdpPort = port;

    if (!ws || ws.readyState !== WebSocket.OPEN) {
      if (ws) {
        const staleSocket = ws;
        ws = null;
        try { staleSocket.close(); } catch { /* already closed */ }
      }
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json/list`);
        if (!response.ok) {
          lastFetchError = `HTTP ${response.status}`;
        } else {
          const targets = await response.json();
          lastTargets = Array.isArray(targets)
            ? targets.slice(0, 8).map((target) => ({ type: target.type, url: target.url }))
            : [];
          const main = Array.isArray(targets)
            ? targets.find((target) => target.type === 'page' && target.url.includes('harness.html'))
            : null;
          if (main) {
            await attachWs(main.webSocketDebuggerUrl);
            const socket = ws;
            if (!socket || socket.readyState !== WebSocket.OPEN) {
              throw new Error('CDP page websocket closed during initial attachment');
            }
            socket.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
          }
        }
      } catch (error) {
        lastConnectionError = error instanceof Error ? error.message : String(error);
      }
    }

    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        const remainingMs = Math.max(1, deadline - Date.now());
        const mounted = await evalJs(
          'typeof window.__mountConnectedApps === \'function\'',
          Math.min(5_000, remainingMs),
        );
        if (mounted === true) return;
        if (mounted === false) lastConnectionError = 'harness mount function is not available yet';
      } catch (error) {
        lastConnectionError = error instanceof Error ? error.message : String(error);
      }
    }
    await sleep(400);
  }

  const exit = childExit ? JSON.stringify(childExit) : 'still-running';
  const stderrTail = childStderr.trim().slice(-3000) || '<empty>';
  throw new Error(
    `Connected Apps CDP did not establish a stable renderer session within ${CDP_DEADLINE_MS / 1000}s; ` +
    `port=${cdpPort ?? 'not-published'}; pid=${child?.pid ?? 'unknown'}; ` +
    `spawnError=${childSpawnError ?? 'none'}; exit=${exit}; ` +
    `lastFetchError=${lastFetchError ?? 'none'}; ` +
    `lastConnectionError=${lastConnectionError ?? 'none'}; ` +
    `targets=${JSON.stringify(lastTargets)}; stderrTail=${stderrTail}`,
  );
}

const connectedAppsEvidenceStates = [];

async function captureConnectedAppsEvidence(state, prefix) {
  if (process.env.OPENBOT_CONNECTED_APPS_EVIDENCE !== '1') return;
  const revision = process.env.OPENBOT_EVIDENCE_HEAD_SHA;
  assert.match(revision ?? '', /^[0-9a-f]{40}$/, 'screenshot evidence is bound to the exact PR head');

  const output = path.join(REPO, 'artifacts', 'ui-acceptance', 'connected-apps');
  fs.mkdirSync(output, { recursive: true });
  const screenshots = [];
  const capture = async (width, height, mobile, filename) => {
    await cdpCall('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile,
    });
    const result = await cdpCall('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: false,
    });
    assert.ok(result.data, 'Chromium returned screenshot bytes');
    fs.writeFileSync(path.join(output, filename), Buffer.from(result.data, 'base64'));
    screenshots.push(filename);
  };

  try {
    await cdpCall('Page.enable');
    await capture(1440, 900, false, `${prefix}-desktop-1440x900.png`);
    await capture(390, 844, true, `${prefix}-mobile-390x844.png`);
  } finally {
    await cdpCall('Emulation.clearDeviceMetricsOverride').catch(() => {});
  }

  connectedAppsEvidenceStates.push({
    state,
    screenshots,
    viewports: [{ width: 1440, height: 900 }, { width: 390, height: 844 }],
  });
  fs.writeFileSync(path.join(output, 'connected-apps-evidence.json'), JSON.stringify({
    revision,
    runtime: 'real Electron / Chromium DevTools Protocol',
    component: 'ConnectedAppsView',
    states: connectedAppsEvidenceStates,
  }, null, 2) + '\n');
}

async function launchHarness() {
  // Minimal Electron app: a window that loads the harness page. The
  // bundle (React + the real ConnectedAppsView) runs in the renderer;
  // `window.openBot` is the mock the harness itself installs.
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-v067b-harness', private: true, version: '0.0.0', main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
let harnessWindow = null;
app.whenReady().then(() => {
  harnessWindow = new BrowserWindow({
    width: 1000, height: 750,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  harnessWindow.on('closed', () => { harnessWindow = null; });
  harnessWindow.loadFile(path.join(__dirname, 'harness.html'));
});
`, 'utf8');
  const productionStyles = fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Connected apps v0.67b harness</title>
<style>${productionStyles}</style>
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'connected-apps-v067b-harness.tsx')],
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
    // Chromium's GPU process is unstable in the headless Xvfb runner; use software rendering.
    '--disable-gpu',
    // Avoid small container /dev/shm limits during the eight-shard test suite.
    '--disable-dev-shm-usage',
    '--remote-debugging-port=0',
    `--user-data-dir=${cdpUserDataDir}`,
  ], {
    cwd: tmpDir,
    detached: process.platform !== 'win32',
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.once('error', (error) => {
    childSpawnError = `${error.name}: ${error.message}`;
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
    handler({ error: { message: 'CDP session closed during Connected Apps teardown (' + id + ')' } });
  }
  pending.clear();
  if (!child) return;
  const proc = child;
  child = null;
  const pid = proc.pid;
  signalAppProcessTree(proc, 'SIGTERM');
  const [leaderExited, groupExited] = await Promise.all([
    waitForExit(proc, 5000),
    waitForProcessGroupExit(pid, 5000),
  ]);
  if (!leaderExited || !groupExited) {
    signalAppProcessTree(proc, 'SIGKILL');
    const [leaderKilled, groupKilled] = await Promise.all([
      waitForExit(proc, 5000),
      waitForProcessGroupExit(pid, 5000),
    ]);
    if (!leaderKilled || !groupKilled) {
      throw new Error('Connected Apps Electron process tree did not exit after SIGTERM/SIGKILL; ' +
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
      const remainingMs = deadline - Date.now();
      last = await evalJs(expression, Math.min(JS_TIMEOUT_MS, remainingMs));
      if (last) return last;
    } catch {
      // Page busy / reloading — keep polling until the scenario deadline.
    }
    await sleep(300);
  }
  throw new Error(`timed out waiting for: ${label} (last value: ${JSON.stringify(last)})`);
}

async function mountScenario(scenario) {
  assert.equal(await evalJs(`window.__mountConnectedApps(${JSON.stringify(scenario)})`), true, `mounting ${scenario}`);
}

const hasTestId = (id) => `!!document.querySelector('[data-testid=${JSON.stringify(id)}]')`;
const bodyHas = (text) => `document.body.textContent.includes(${JSON.stringify(text)})`;

test.before(async () => {
  if (!hasDisplay) return;
  try {
    await launchHarness();
  } catch (error) {
    console.error('[connected-apps Electron] launch failed: ' +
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
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } else {
      console.error('[connected-apps Electron] preserving temporary profile because process-group teardown did not complete: ' + tmpDir);
    }
  }
  if (pageExceptions.length > 0) {
    console.error('[connected-apps Electron] renderer exceptions: ' + pageExceptions.slice(0, 8).join('\\n'));
  }
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\\n')}`);
});

test('renderer: apps loading / loaded / empty / error + retry', { skip: !hasDisplay, timeout: CDP_DEADLINE_MS }, async () => {
  try {
  // Loading: apps:list never settles, Composio loads fine.
  await mountScenario('apps-loading');
  await waitFor(hasTestId('apps-loading'), 20_000, 'apps loading line to appear');
  assert.equal(await evalJs(`document.querySelector('[data-testid="apps-loading-announcement"]')?.getAttribute('role')`), 'status', 'Apps persistent region has status role');
  assert.equal(await evalJs(`document.querySelector('[data-testid="apps-loading-announcement"]')?.getAttribute('aria-live')`), 'polite', 'Apps persistent region is polite');
  assert.equal(await evalJs(`document.querySelector('[data-testid="apps-loading-announcement"]')?.textContent.trim().length > 0`), true, 'Apps live region receives text after it mounts');
  await captureConnectedAppsEvidence('AppsLoading', 'connected-apps-apps-loading');
  assert.equal(await evalJs(`!!document.querySelector('[data-section="apps"]')?.getAttribute('aria-label')`), true, 'apps content is a named region');
  assert.equal(await evalJs(hasTestId('apps-empty')), false, 'no empty state while loading');
  assert.equal(await evalJs(bodyHas('Composio (tích hợp thêm, opt-in)')), true, 'Composio section loads independently');

  // Loaded: two apps, no loading line, no empty state.
  await mountScenario('apps-loaded');
  await waitFor(bodyHas('Local Notes'), 20_000, 'first sample app to list');
  assert.equal(await evalJs(bodyHas('Local Files')), true, 'second sample app lists too');
  assert.equal(await evalJs(hasTestId('apps-loading')), false, 'no loading line once loaded');
  assert.equal(await evalJs(hasTestId('apps-loading-announcement')), true, 'Apps live region remains mounted after loading');
  assert.equal(await evalJs(`document.querySelector('[data-testid="apps-loading-announcement"]')?.textContent.trim()`), '', 'Apps live region clears after loading settles');
  assert.equal(await evalJs(hasTestId('apps-empty')), false, 'no empty state when apps exist');

  // Empty: the list answered with no apps.
  await mountScenario('apps-empty');
  await waitFor(hasTestId('apps-empty'), 20_000, 'apps empty state to appear');
  assert.equal(await evalJs(bodyHas('Chưa có app nào được kết nối.')), true, 'empty line text');
  assert.equal(await evalJs(bodyHas('Kết nối app trong mục này')), true, 'empty hint text');
  assert.equal(await evalJs(hasTestId('apps-loading')), false, 'no loading line once the empty answer arrived');

  // Error + retry: first call rejects, retry answers with the apps.
  await mountScenario('apps-error');
  await waitFor(hasTestId('apps-retry'), 20_000, 'apps retry button to appear');
  assert.equal(await evalJs(bodyHas('Không tải được danh sách app.')), true, 'apps load error text');
  assert.equal(await evalJs(`document.querySelector('[data-testid="apps-load-error"]')?.getAttribute('role')`), 'alert', 'apps load errors are announced assertively');
  assert.equal(await evalJs(`(() => { const b = document.querySelector('[data-testid="apps-retry"]'); if (!b || b.disabled) return false; b.click(); return true; })()`), true, 'clicking apps retry');
  await waitFor(bodyHas('Local Notes'), 20_000, 'apps to list after retry');
  assert.equal(await evalJs(hasTestId('apps-retry')), false, 'retry button gone after a successful retry');
  assert.equal(await evalJs(bodyHas('Không tải được danh sách app.')), false, 'error text gone after a successful retry');
  } catch (error) {
    console.error('[connected-apps Electron] apps scenario failed: ' + (error instanceof Error ? error.stack : String(error)));
    throw error;
  }
});

test('renderer: Composio loading / empty / error + retry', { skip: !hasDisplay }, async () => {
  // Loading: get-state never settles, apps load fine.
  await mountScenario('composio-loading');
  await waitFor(hasTestId('composio-loading'), 20_000, 'Composio loading line to appear');
  assert.equal(await evalJs(`document.querySelector('[data-testid="composio-loading-announcement"]')?.getAttribute('role')`), 'status', 'Composio persistent region has status role');
  assert.equal(await evalJs(`document.querySelector('[data-testid="composio-loading-announcement"]')?.getAttribute('aria-live')`), 'polite', 'Composio persistent region is polite');
  assert.equal(await evalJs(`document.querySelector('[data-testid="composio-loading-announcement"]')?.textContent.trim().length > 0`), true, 'Composio live region receives text after it mounts');
  await captureConnectedAppsEvidence('ComposioLoading', 'connected-apps-composio-loading');
  assert.equal(await evalJs(hasTestId('composio-empty')), false, 'no empty state while loading');
  assert.equal(await evalJs(bodyHas('Local Notes')), true, 'apps list loads independently');

  // Empty: get-state answered null (method not exposed).
  await mountScenario('composio-empty');
  await waitFor(hasTestId('composio-empty'), 20_000, 'Composio empty state to appear');
  assert.equal(await evalJs(hasTestId('composio-loading-announcement')), true, 'Composio live region remains mounted after loading');
  assert.equal(await evalJs(`document.querySelector('[data-testid="composio-loading-announcement"]')?.textContent.trim()`), '', 'Composio live region clears after loading settles');
  assert.equal(await evalJs(bodyHas('Chưa có trạng thái Composio.')), true, 'empty line text');
  assert.equal(await evalJs(bodyHas('Composio chưa gửi trạng thái về')), true, 'empty hint text');
  assert.equal(await evalJs(hasTestId('composio-loading')), false, 'no loading line once the empty answer arrived');

  // Error + retry: first call rejects, retry answers with the state.
  await mountScenario('composio-error');
  await waitFor(hasTestId('composio-retry'), 20_000, 'Composio retry button to appear');
  assert.equal(await evalJs(bodyHas('Không tải được trạng thái Composio.')), true, 'Composio load error text');
  assert.equal(await evalJs(`document.querySelector('[data-testid="composio-load-error"]')?.getAttribute('role')`), 'alert', 'Composio load errors are announced assertively');
  assert.equal(await evalJs(`(() => { const b = document.querySelector('[data-testid="composio-retry"]'); if (!b || b.disabled) return false; b.click(); return true; })()`), true, 'clicking Composio retry');
  await waitFor(bodyHas('Composio (tích hợp thêm, opt-in)'), 20_000, 'Composio section to appear after retry');
  assert.equal(await evalJs(hasTestId('composio-retry')), false, 'retry button gone after a successful retry');
  assert.equal(await evalJs(bodyHas('Không tải được trạng thái Composio.')), false, 'error text gone after a successful retry');
  assert.equal(await evalJs(bodyHas('Chưa có Composio API key')), true, 'loaded section shows the key-missing line');
});

test('renderer: Apps polite live region stays mounted across the same-instance load transition', { skip: !hasDisplay }, async () => {
  await mountScenario('apps-delayed-load');
  const region = '[data-testid="apps-loading-announcement"]';
  await waitFor(`document.querySelector(${JSON.stringify(region)})?.textContent.trim().length > 0`, 20_000, 'Apps live region to receive its loading message');
  assert.equal(await evalJs(`window.__appsLiveRegion = document.querySelector(${JSON.stringify(region)}); !!window.__appsLiveRegion`), true, 'capture the initial live-region DOM node');
  assert.equal(await evalJs('window.__resolveAppsLoad()'), true, 'resolve the pending Apps IPC without remounting');
  await waitFor(`document.body.textContent.includes('Local Notes') && document.querySelector(${JSON.stringify(region)})?.textContent.trim() === ''`, 20_000, 'Apps list to appear and its same-instance announcement to clear');
  assert.equal(await evalJs(`document.querySelector(${JSON.stringify(region)}) === window.__appsLiveRegion`), true, 'the exact same Apps live-region node remains mounted');
});

test('renderer: Composio polite live region stays mounted across the same-instance load transition', { skip: !hasDisplay }, async () => {
  await mountScenario('composio-delayed-load');
  const region = '[data-testid="composio-loading-announcement"]';
  await waitFor(`document.querySelector(${JSON.stringify(region)})?.textContent.trim().length > 0`, 20_000, 'Composio live region to receive its loading message');
  assert.equal(await evalJs(`window.__composioLiveRegion = document.querySelector(${JSON.stringify(region)}); !!window.__composioLiveRegion`), true, 'capture the initial live-region DOM node');
  assert.equal(await evalJs('window.__resolveComposioLoad()'), true, 'resolve the pending Composio IPC without remounting');
  await waitFor(`document.body.textContent.includes('Composio (tích hợp thêm, opt-in)') && document.querySelector(${JSON.stringify(region)})?.textContent.trim() === ''`, 20_000, 'Composio section to appear and its same-instance announcement to clear');
  assert.equal(await evalJs(`document.querySelector(${JSON.stringify(region)}) === window.__composioLiveRegion`), true, 'the exact same Composio live-region node remains mounted');
});

test('renderer: GitHub PAT flow — paste token, save, connected, disconnect', { skip: !hasDisplay }, async () => {
  // v0.68b: the GitHub token app renders a password input + save button
  // while not connected. Typing a visibly fake PAT and saving must call
  // 'apps:set-token' exactly once with that token, flip the status to
  // connected, hide the form and show the disconnect button; disconnect
  // must bring the form back. No real token is used anywhere.
  await mountScenario('github-token');
  await waitFor(hasTestId('app-token-input-github'), 20_000, 'GitHub PAT input to appear');
  assert.equal(await evalJs(bodyHas('GitHub')), true, 'GitHub app lists');
  assert.equal(await evalJs(bodyHas('github.com')), true, 'PAT hint tells where to create the token');
  assert.equal(await evalJs(hasTestId('app-disconnect-github')), false, 'no disconnect button while not connected');
  assert.equal(
    await evalJs(`(() => { const i = document.querySelector('[data-testid="app-token-input-github"]'); return i ? i.type : null; })()`),
    'password',
    'PAT input is a password field',
  );

  // Type into the React controlled input via the native value setter.
  assert.equal(
    await evalJs(`(() => {
      const input = document.querySelector('[data-testid="app-token-input-github"]');
      if (!input) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'ghp_test_fake_token_123');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return input.value === 'ghp_test_fake_token_123';
    })()`),
    true,
    'typing the fake PAT into the input',
  );
  assert.equal(
    await evalJs(`(() => { const b = document.querySelector('[data-testid="app-token-save-github"]'); if (!b || b.disabled) return false; b.click(); return true; })()`),
    true,
    'clicking the PAT save button',
  );
  await waitFor(bodyHas('Đã kết nối'), 20_000, 'GitHub status to flip to connected');
  assert.deepEqual(
    await evalJs('window.__githubTokenCalls'),
    [{ appId: 'github', token: 'ghp_test_fake_token_123' }],
    'exactly one set-token call with the pasted PAT',
  );
  assert.equal(await evalJs(hasTestId('app-token-input-github')), false, 'PAT form hides once connected');
  assert.equal(await evalJs(hasTestId('app-token-save-github')), false, 'PAT save button hides once connected');
  assert.equal(await evalJs(hasTestId('app-disconnect-github')), true, 'disconnect button shows once connected');

  // Disconnect: the token is revoked and the PAT form comes back.
  assert.equal(
    await evalJs(`(() => { const b = document.querySelector('[data-testid="app-disconnect-github"]'); if (!b || b.disabled) return false; b.click(); return true; })()`),
    true,
    'clicking disconnect',
  );
  await waitFor(hasTestId('app-token-input-github'), 20_000, 'PAT form to come back after disconnect');
  assert.deepEqual(
    await evalJs('window.__githubDisconnectCalls'),
    [{ appId: 'github' }],
    'exactly one disconnect call for github',
  );
  assert.equal(await evalJs(bodyHas('Chưa kết nối')), true, 'GitHub status back to not connected');
});
