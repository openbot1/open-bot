/**
 * Real Electron / Chromium visual smoke for the production ApprovalCard.
 * Captures both the collapsed summary and expanded JSON editor state.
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
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-approval-card-visual-'));
const profileDir = path.join(tmpDir, 'electron-cdp-profile');
const bundlePath = path.join(tmpDir, 'bundle.js');

let child = null;
let childExit = null;
let childSpawnError = null;
let childStderr = '';
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];
const evidenceStates = [];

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
  if (result.exceptionDetails) throw new Error(`Renderer evaluation failed: ${JSON.stringify(result.exceptionDetails).slice(0, 700)}`);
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
      for (const [id, handler] of pending) handler({ error: { message: `CDP websocket closed before response ${id}` } });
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
      const page = targets.find((item) => item.type === 'page' && item.url.includes('approval-card-evidence.html'));
      if (!page) {
        await sleep(300);
        continue;
      }
      await attachWs(page.webSocketDebuggerUrl);
      await cdpCall('Runtime.enable');
      await cdpCall('Page.enable');
      if (await evalJs("typeof window.__mountApprovalCardEvidence === 'function'")) return;
      lastError = 'ApprovalCard fixture mount function not available yet';
      ws?.close();
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
    }
    await sleep(300);
  }
  throw new Error(
    `ApprovalCard Electron renderer did not become ready: port=${port ?? 'unavailable'}; ` +
    `spawnError=${childSpawnError ?? 'none'}; exit=${JSON.stringify(childExit)}; ` +
    `lastError=${lastError ?? 'none'}; targets=${JSON.stringify(lastTargets)}; ` +
    `stderr=${childStderr.trim().slice(-2500) || '<empty>'}`,
  );
}

async function launchHarness() {
  fs.mkdirSync(profileDir, { recursive: true });
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'approval-card-visual-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  const styles = fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-approval-card-visual-evidence',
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
  win.loadFile(path.join(__dirname, 'approval-card-evidence.html'));
});
`, 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'approval-card-evidence.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Open Bot — Approval Card accessibility evidence</title>
<style>${styles}</style>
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
      // Retry while React commits the renderer.
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${label}; last value=${JSON.stringify(last)}`);
}

async function captureState(state, prefix) {
  const revision = process.env.APPROVAL_CARD_VISUAL_EVIDENCE_HEAD_SHA;
  assert.match(revision ?? '', /^[0-9a-f]{40}$/, 'ApprovalCard evidence must identify the exact PR head');
  const output = path.join(REPO, 'artifacts', 'ui-acceptance', 'approval-card');
  fs.mkdirSync(output, { recursive: true });
  const screenshots = [];
  const capture = async (width, height, mobile, filename) => {
    await cdpCall('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    const image = await cdpCall('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    assert.ok(image.data, 'Chromium returned screenshot bytes');
    fs.writeFileSync(path.join(output, filename), Buffer.from(image.data, 'base64'));
    screenshots.push(filename);
  };
  try {
    await capture(1440, 900, false, `${prefix}-desktop-1440x900.png`);
    await capture(390, 844, true, `${prefix}-mobile-390x844.png`);
  } finally {
    await cdpCall('Emulation.clearDeviceMetricsOverride').catch(() => {});
  }
  evidenceStates.push({
    state,
    screenshots,
    viewports: [{ width: 1440, height: 900 }, { width: 390, height: 844 }],
  });
  fs.writeFileSync(path.join(output, 'approval-card-evidence.json'), JSON.stringify({
    headSha: revision,
    runtime: 'real Electron / Chromium DevTools Protocol',
    component: 'ApprovalCard',
    states: evidenceStates,
  }, null, 2) + '\n');
}

async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  for (const [id, handler] of pending) handler({ error: { message: `CDP teardown (${id})` } });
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

test('ApprovalCard renders accessible summaries and an expandable JSON editor in real Electron', {
  skip: !hasDisplay,
  timeout: CDP_DEADLINE_MS,
}, async () => {
  assert.equal(await evalJs('window.__mountApprovalCardEvidence()'), true, 'mounting real ApprovalCard instances');
  await waitFor("document.querySelectorAll('.approval[role=\"alert\"]').length === 2", 15_000, 'two approval alerts');

  const summaryState = await evalJs(`(() => {
    const alerts = [...document.querySelectorAll('.approval[role="alert"]')];
    const ids = [...document.querySelectorAll('[id]')].map((node) => node.id);
    return {
      alerts: alerts.length,
      uniqueIds: ids.length === new Set(ids).size,
      refsResolve: alerts.every((alert) => {
        const name = alert.getAttribute('aria-labelledby');
        const description = (alert.getAttribute('aria-describedby') || '').split(' ');
        return !!name && !!alert.querySelector('#' + CSS.escape(name)) &&
          description.length > 0 && description.every((id) => !!alert.querySelector('#' + CSS.escape(id)));
      }),
      disclosureCount: document.querySelectorAll('button[aria-controls]').length,
      allCollapsed: [...document.querySelectorAll('button[aria-controls]')].every((button) =>
        button.getAttribute('aria-expanded') === 'false' &&
        document.getElementById(button.getAttribute('aria-controls'))?.hidden === true),
      namedInputs: [...document.querySelectorAll('.approval textarea')].every((input) =>
        !!input.getAttribute('aria-label') && !!input.getAttribute('aria-describedby')),
      allowDenyActions: document.querySelectorAll('.approval .btn.ok').length === 2 &&
        document.querySelectorAll('.approval .btn.danger').length === 2,
    };
  })()`);
  assert.deepEqual(summaryState, {
    alerts: 2,
    uniqueIds: true,
    refsResolve: true,
    disclosureCount: 2,
    allCollapsed: true,
    namedInputs: true,
    allowDenyActions: true,
  });
  assert.equal(await evalJs('window.__approvalResponses.length'), 0, 'mounting cards does not submit a decision');

  if (process.env.APPROVAL_CARD_VISUAL_EVIDENCE === '1') {
    await captureState('CollapsedSummary', 'approval-card-collapsed');
  }

  assert.equal(await evalJs(`(() => {
    const button = document.querySelector('.approval button[aria-controls]');
    if (!button) return false;
    button.click();
    return true;
  })()`), true, 'opening the first card JSON editor');
  await waitFor(`(() => {
    const button = document.querySelector('.approval button[aria-controls]');
    const region = document.getElementById(button?.getAttribute('aria-controls') || '');
    return button?.getAttribute('aria-expanded') === 'true' && region && !region.hidden &&
      region.querySelector('textarea')?.getAttribute('aria-invalid') === 'false';
  })()`, 10_000, 'expanded JSON editor');
  assert.equal(await evalJs('window.__approvalResponses.length'), 0, 'opening editor does not submit a decision');
  if (process.env.APPROVAL_CARD_VISUAL_EVIDENCE === '1') {
    await captureState('ExpandedJsonEditor', 'approval-card-json-editor');
  }
});
