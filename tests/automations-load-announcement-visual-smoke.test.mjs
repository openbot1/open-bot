/**
 * Real Electron / Chromium smoke for Automations' persistent polite loading
 * region. A deferred in-memory IPC promise holds the component in loading
 * until after desktop and phone screenshots have been captured.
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
import { processGroupExists, signalAppProcessTree, waitForExit, waitForProcessGroupExit } from './process-tree.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-automations-load-'));
const profileDir = path.join(tmpDir, 'electron-cdp-profile');
const bundlePath = path.join(tmpDir, 'bundle.js');

let child = null;
let childSpawnError = null;
let childExit = null;
let childStderr = '';
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];

function cdpCall(method, params = {}, timeoutMs = 15_000) {
  const socket = ws;
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return Promise.reject(new Error('CDP page websocket is not open'));
  }
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP command timed out: ${method}`));
    }, timeoutMs);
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

async function evalJs(expression, timeoutMs = 15_000) {
  const result = await cdpCall('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  }, timeoutMs);
  if (result.exceptionDetails) {
    throw new Error(`Renderer evaluation failed: ${JSON.stringify(result.exceptionDetails).slice(0, 700)}`);
  }
  return result.result?.value;
}

function attachWs(pageUrl) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(pageUrl);
    ws = socket;
    let opened = false;
    socket.onopen = () => { opened = true; resolve(); };
    socket.onerror = () => {
      if (!opened) reject(new Error('CDP websocket failed to open'));
    };
    socket.onclose = () => {
      if (ws === socket) ws = null;
      for (const [id, handler] of pending) {
        handler({ error: { message: `CDP websocket closed before response ${id}` } });
      }
      pending.clear();
      if (!opened) reject(new Error('CDP websocket closed before opening'));
    };
    socket.onmessage = (event) => {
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
  let port = null;
  let lastTargets = [];
  let lastError = null;
  while (Date.now() < deadline) {
    if (childSpawnError || childExit) break;
    port = readDevToolsPort(profileDir, undefined, childStderr);
    if (port === null) {
      await sleep(300);
      continue;
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (!response.ok) {
        lastError = `DevTools HTTP ${response.status}`;
        await sleep(300);
        continue;
      }
      const targets = await response.json();
      lastTargets = targets.slice(0, 6).map((item) => ({ type: item.type, url: item.url }));
      const page = targets.find((item) => item.type === 'page' && item.url.includes('automations-load-evidence.html'));
      if (!page) {
        await sleep(300);
        continue;
      }
      await attachWs(page.webSocketDebuggerUrl);
      await cdpCall('Runtime.enable');
      await cdpCall('Page.enable');
      if (await evalJs("typeof window.__mountAutomationsLoadHarness === 'function'")) return;
      lastError = 'fixture mount function not available yet';
      ws?.close();
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
    }
    await sleep(300);
  }
  throw new Error(
    `Automations Electron renderer did not become ready: port=${port ?? 'unavailable'}; ` +
    `spawnError=${childSpawnError ?? 'none'}; exit=${JSON.stringify(childExit)}; ` +
    `lastError=${lastError ?? 'none'}; targets=${JSON.stringify(lastTargets)}; ` +
    `stderr=${childStderr.trim().slice(-2500) || '<empty>'}`,
  );
}

async function launchHarness() {
  fs.mkdirSync(profileDir, { recursive: true });
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'automations-load-announcement-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.css': 'empty' },
    logLevel: 'warning',
  });

  const globalStyles = fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
  const componentStyles = fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/AutomationsView.css'), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-automations-load-evidence',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'automations-load-evidence.html'));
});
`, 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'automations-load-evidence.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Open Bot — Automations loading evidence</title>
<style>${globalStyles}\n${componentStyles}</style>
</head>
<body><main id="root"></main><script src="./bundle.js"></script></body>
</html>
`, 'utf8');

  childSpawnError = null;
  childExit = null;
  childStderr = '';
  child = spawn(ELECTRON, [
    tmpDir,
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
  ], {
    cwd: tmpDir,
    detached: process.platform !== 'win32',
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.once('error', (error) => { childSpawnError = `${error.name}: ${error.message}`; });
  child.once('exit', (code, signal) => { childExit = { code, signal }; });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { childStderr = (childStderr + chunk).slice(-8_000); });
  await connectCdp();
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evalJs(expression, Math.min(10_000, deadline - Date.now()));
      if (last) return last;
    } catch {
      // Retry while React commits the state transition.
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${label}; last value=${JSON.stringify(last)}`);
}

async function captureScreenshots() {
  const revision = process.env.AUTOMATIONS_LOAD_EVIDENCE_HEAD_SHA;
  assert.match(revision ?? '', /^[0-9a-f]{40}$/, 'Automations evidence must identify the exact PR head');
  const output = path.join(REPO, 'artifacts', 'ui-acceptance', 'automations-accessibility');
  fs.mkdirSync(output, { recursive: true });

  const capture = async (width, height, mobile, filename) => {
    await cdpCall('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    const image = await cdpCall('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    assert.ok(image.data, 'Chromium returned screenshot bytes');
    fs.writeFileSync(path.join(output, filename), Buffer.from(image.data, 'base64'));
  };

  try {
    await capture(1440, 900, false, 'automations-load-desktop-1440x900.png');
    await capture(390, 844, true, 'automations-load-mobile-390x844.png');
  } finally {
    await cdpCall('Emulation.clearDeviceMetricsOverride').catch(() => {});
  }

  fs.writeFileSync(path.join(output, 'automations-load-evidence.json'), JSON.stringify({
    headSha: revision,
    runtime: 'real Electron / Chromium DevTools Protocol',
    component: 'AutomationsView',
    state: 'initial loading while listAutomations IPC is held pending',
    screenshots: ['automations-load-desktop-1440x900.png', 'automations-load-mobile-390x844.png'],
    viewports: [{ width: 1440, height: 900 }, { width: 390, height: 844 }],
  }, null, 2) + '\n');
}

async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  for (const [id, handler] of pending) {
    handler({ error: { message: `CDP session closed during teardown (${id})` } });
  }
  pending.clear();
  if (!child) return;
  const process = child;
  child = null;
  const pid = process.pid;
  signalAppProcessTree(process, 'SIGTERM');
  const [leaderExited, groupExited] = await Promise.all([
    waitForExit(process, 5000),
    waitForProcessGroupExit(pid, 5000),
  ]);
  if (!leaderExited || !groupExited) {
    signalAppProcessTree(process, 'SIGKILL');
    const [leaderKilled, groupKilled] = await Promise.all([
      waitForExit(process, 5000),
      waitForProcessGroupExit(pid, 5000),
    ]);
    if (!leaderKilled || !groupKilled) {
      throw new Error(`Electron process tree did not exit; pid=${pid}; groupStillExists=${processGroupExists(pid)}`);
    }
  }
}

test.before(async () => {
  if (!hasDisplay) return;
  await launchHarness();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, `Renderer exceptions: ${pageExceptions.slice(0, 4).join('\n')}`);
});

test('Automations mounts an empty polite status region, announces loading and clears it without remounting', {
  skip: !hasDisplay,
  timeout: CDP_DEADLINE_MS,
}, async () => {
  assert.equal(await evalJs('window.__mountAutomationsLoadHarness()'), true, 'mounting real AutomationsView');
  const region = '[data-testid="automations-load-announcer"]';
  await waitFor(`document.querySelector(${JSON.stringify(region)})?.textContent.trim().length > 0`, 15_000, 'post-mount loading announcement');

  assert.equal(await evalJs(`document.querySelector(${JSON.stringify(region)})?.getAttribute('role')`), 'status');
  assert.equal(await evalJs(`document.querySelector(${JSON.stringify(region)})?.getAttribute('aria-live')`), 'polite');
  assert.equal(await evalJs(`document.querySelector(${JSON.stringify(region)})?.getAttribute('aria-atomic')`), 'true');
  assert.equal(await evalJs(`window.__automationsLiveRegion = document.querySelector(${JSON.stringify(region)}); !!window.__automationsLiveRegion`), true, 'recording the initial live-region node');
  assert.equal(await evalJs(`!!document.querySelector('p[aria-hidden="true"]')`), true, 'visible loading copy remains present but is hidden from the accessibility tree');

  if (process.env.AUTOMATIONS_LOAD_EVIDENCE === '1') {
    await captureScreenshots();
  }

  assert.equal(await evalJs('window.__resolveAutomationList()'), true, 'resolving the deferred list IPC');
  await waitFor(
    `document.querySelector(${JSON.stringify(region)}) === window.__automationsLiveRegion && document.querySelector(${JSON.stringify(region)})?.textContent.trim() === '' && !document.querySelector('p[aria-hidden="true"]')`,
    15_000,
    'same live region to clear when loading settles',
  );
  assert.equal(await evalJs(`document.querySelectorAll(${JSON.stringify(region)}).length`), 1, 'the live-region node remains mounted exactly once');
});
