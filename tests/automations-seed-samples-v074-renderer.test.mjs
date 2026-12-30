/**
 * Renderer test for v0.74d — AutomationsView "Nạp dữ liệu mẫu" button.
 *
 * Mounts the real AutomationsView in a REAL Electron renderer
 * (Chromium) under xvfb, with a mocked `window.openBot` (see
 * tests/fixtures/automations-seed-v074-harness.tsx):
 *   ok:             click "Nạp dữ liệu mẫu" -> the 4 sample
 *                   automations appear in the list + "Đã nạp 4
 *                   automation mẫu (0 đã có sẵn)."
 *   already-seeded: store already holds the 4 samples -> click
 *                   shows "Dữ liệu mẫu đã có đủ (4 automation)."
 *                   and the list still holds exactly 4.
 *   seed-fails:     seedSampleAutomations rejects -> the IPC error
 *                   ("seed boom") shows, the list stays empty.
 *
 * Fails on any uncaught renderer exception.
 * Skips when there is no DISPLAY — same convention as the other
 * smoke tests.
 *
 * Run: xvfb-run -a node --test tests/automations-seed-samples-v074-renderer.test.mjs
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
const JS_TIMEOUT_MS = 15000;

const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-auto-seed-v074-'));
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

function attachWs(pageUrl) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(pageUrl);
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP websocket failed to open'));
    ws.onclose = () => {
      for (const [id, handler] of pending) handler({ error: { message: 'CDP websocket closed during Automations teardown (' + id + ')' } });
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
  // Each Electron harness owns an isolated profile and asks Chromium for an
  // OS-assigned port. PID-derived ports collide with parallel renderer tests.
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
        const response = await fetch(`http://127.0.0.1:${port}/json/list`);
        if (!response.ok) {
          lastFetchError = `HTTP ${response.status}`;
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
        lastFetchError = `${error.name}: ${error.message}`;
      }
    }
    await sleep(500);
  }
  if (!pageUrl) {
    const exit = childExit ? JSON.stringify(childExit) : 'still-running';
    const stderrTail = childStderr.trim().slice(-3000) || '<empty>';
    throw new Error(
      `CDP page target (harness.html) did not appear in ${CDP_DEADLINE_MS / 1000}s; ` +
      `port=${cdpPort ?? 'not-published'}; pid=${child?.pid ?? 'unknown'}; ` +
      `spawnError=${childSpawnError ?? 'none'}; exit=${exit}; ` +
      `lastFetchError=${lastFetchError ?? 'none'}; ` +
      `targets=${JSON.stringify(lastTargets)}; stderrTail=${stderrTail}`,
    );
  }
  await attachWs(pageUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
  const mountDeadline = Date.now() + 30_000;
  while (Date.now() < mountDeadline) {
    const ok = await evalJs(`typeof window.__mountAutomations === 'function'`);
    if (ok) return;
    await sleep(500);
  }
  throw new Error('harness did not expose __mountAutomations within 30s');
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-v074-harness', private: true, version: '0.0.0', main: 'main.js',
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
<title>AutomationsView seed v0.74d harness</title>
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'automations-seed-v074-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  fs.mkdirSync(cdpUserDataDir, { recursive: true });
  childSpawnError = null;
  childExit = null;
  childStderr = '';
  cdpPort = null;
  child = spawn(ELECTRON, [
    tmpDir,
    '--no-sandbox',
    '--remote-debugging-port=0',
    `--user-data-dir=${cdpUserDataDir}`,
  ], {
    cwd: tmpDir,
    detached: process.platform !== 'win32',
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.once('error', (error) => { childSpawnError = error.message; });
  child.once('exit', (code, signal) => { childExit = { code, signal }; });
  child.stderr.on('data', (chunk) => {
    childStderr = (childStderr + chunk.toString()).slice(-8000);
  });
  await connectCdp();
}

async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  for (const [id, handler] of pending) {
    handler({ error: { message: 'CDP session closed during Automations teardown (' + id + ')' } });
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
      throw new Error('Automations Electron process tree did not exit after SIGTERM/SIGKILL; ' +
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
const clickTestId = (testId) => `(() => { const b = document.querySelector('[data-testid="${testId}"]'); if (!b || b.disabled) return false; b.click(); return true; })()`;
const countSampleNames = `['Morning brief (auto)', 'Weekly report (auto)', 'Notes changed — update index', 'Agent finished — notify'].filter((n) => document.body.textContent.includes(n)).length`;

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
    else console.error('[automations Electron] preserving temporary profile because process-group teardown did not complete: ' + tmpDir);
  }
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\\n')}`);
});

test('renderer: bấm "Nạp dữ liệu mẫu" thì 4 sample xuất hiện + báo đã nạp 4', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountAutomations('ok')`), true, 'mounting AutomationsView ok');
  await waitFor(bodyHas('Nạp dữ liệu mẫu'), 10_000, 'seed button to render');
  assert.equal(await evalJs(bodyHas('Morning brief (auto)')), false, 'no samples before seeding');
  assert.equal(await evalJs(clickTestId('automations-seed-samples')), true, 'clicking seed button');
  await waitFor(bodyHas('Đã nạp 4 automation mẫu (0 đã có sẵn).'), 10_000, 'seed success message to show');
  assert.equal(await evalJs(countSampleNames), 4, 'all 4 sample automations must be listed');
});

test('renderer: seed khi đã đủ mẫu thì báo đã có đủ, danh sách vẫn đúng 4', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountAutomations('already-seeded')`), true, 'mounting AutomationsView already-seeded');
  await waitFor(bodyHas('Morning brief (auto)'), 10_000, 'seeded list to load');
  assert.equal(await evalJs(countSampleNames), 4, '4 samples listed before re-seeding');
  assert.equal(await evalJs(clickTestId('automations-seed-samples')), true, 'clicking seed button again');
  await waitFor(bodyHas('Dữ liệu mẫu đã có đủ (4 automation).'), 10_000, 'already-seeded message to show');
  assert.equal(await evalJs(countSampleNames), 4, 're-seeding must not duplicate samples');
});

test('renderer: seed lỗi thì hiện lỗi IPC, danh sách vẫn trống', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountAutomations('seed-fails')`), true, 'mounting AutomationsView seed-fails');
  await waitFor(bodyHas('Nạp dữ liệu mẫu'), 10_000, 'seed button to render');
  assert.equal(await evalJs(clickTestId('automations-seed-samples')), true, 'clicking seed button');
  await waitFor(bodyHas('seed boom'), 10_000, 'seed IPC error to show');
  assert.equal(await evalJs(bodyHas('Đã nạp')), false, 'must NOT show a success message on seed failure');
  assert.equal(await evalJs(countSampleNames), 0, 'no samples listed after failed seed');
});
