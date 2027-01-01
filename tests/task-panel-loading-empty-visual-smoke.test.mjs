/**
 * Real Electron / Chromium evidence for TaskPanel loading and settled-empty states.
 * The harness updates props in-place so the test can prove its live-region node survives.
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
const evidenceMode = process.env.TASK_PANEL_EVIDENCE === '1';
const hasDisplay = evidenceMode && Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-task-panel-evidence-'));
const profileDir = path.join(tmpDir, 'electron-cdp-profile');
const bundlePath = path.join(tmpDir, 'bundle.js');
const outputDir = path.join(REPO, 'artifacts', 'ui-acceptance', 'task-panel');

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
  if (!socket || socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('CDP page websocket is not open'));
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP command timed out: ${method}`)); }, timeoutMs);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP ${method}: ${message.error.message ?? JSON.stringify(message.error)}`));
      resolve(message.result ?? {});
    });
    try { socket.send(JSON.stringify({ id, method, params })); }
    catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
  });
}

async function evalJs(expression, timeoutMs = 15_000) {
  const result = await cdpCall('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, timeoutMs);
  if (result.exceptionDetails) throw new Error(`Renderer evaluation failed: ${JSON.stringify(result.exceptionDetails).slice(0, 700)}`);
  return result.result?.value;
}

function attachWs(pageUrl) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(pageUrl);
    ws = socket;
    let opened = false;
    socket.onopen = () => { opened = true; resolve(); };
    socket.onerror = () => { if (!opened) reject(new Error('CDP websocket failed to open')); };
    socket.onclose = () => {
      if (ws === socket) ws = null;
      for (const [id, handler] of pending) handler({ error: { message: `CDP websocket closed before response ${id}` } });
      pending.clear();
      if (!opened) reject(new Error('CDP websocket closed before opening'));
    };
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') { pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1000)); return; }
      if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); }
    };
  });
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let port = null, lastTargets = [], lastError = null;
  while (Date.now() < deadline) {
    if (childSpawnError || childExit) break;
    port = readDevToolsPort(profileDir, undefined, childStderr);
    if (port === null) { await sleep(300); continue; }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (!response.ok) { lastError = `DevTools HTTP ${response.status}`; await sleep(300); continue; }
      const targets = await response.json();
      lastTargets = targets.slice(0, 6).map((item) => ({ type: item.type, url: item.url }));
      const page = targets.find((item) => item.type === 'page' && item.url.includes('task-panel-evidence.html'));
      if (!page) { await sleep(300); continue; }
      await attachWs(page.webSocketDebuggerUrl);
      await cdpCall('Runtime.enable');
      await cdpCall('Page.enable');
      await cdpCall('Accessibility.enable');
      if (await evalJs("typeof window.__mountTaskPanelHarness === 'function'")) return;
      lastError = 'Task Panel fixture mount function not available yet';
      ws?.close();
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
    }
    await sleep(300);
  }
  throw new Error(`Task Panel Electron renderer did not become ready: port=${port ?? 'unavailable'}; spawnError=${childSpawnError ?? 'none'}; exit=${JSON.stringify(childExit)}; lastError=${lastError ?? 'none'}; targets=${JSON.stringify(lastTargets)}; stderr=${childStderr.trim().slice(-2500) || '<empty>'}`);
}

async function launchHarness() {
  fs.mkdirSync(profileDir, { recursive: true });
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'task-panel-loading-empty-harness.tsx')],
    bundle: true, format: 'iife', platform: 'browser', jsx: 'automatic', outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.css': 'empty' }, logLevel: 'warning',
  });
  const globalStyles = fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
  const componentStyles = fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/TaskPanel.css'), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'open-bot-task-panel-evidence', private: true, version: '0.0.0', main: 'main.js' }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 1440, height: 900, webPreferences: { contextIsolation: true, nodeIntegration: false } });
  win.loadFile(path.join(__dirname, 'task-panel-evidence.html'));
});
`, 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'task-panel-evidence.html'), `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Open Bot — Task Panel loading/empty evidence</title>
<style>${globalStyles}\n${componentStyles}
#root { width: min(100%, 860px); min-height: 100vh; margin: 0 auto; padding: 24px; }
@media (max-width: 520px) { #root { padding: 12px; } }
</style></head><body><main id="root"></main><script src="./bundle.js"></script></body></html>`, 'utf8');
  childSpawnError = null; childExit = null; childStderr = '';
  child = spawn(ELECTRON, [tmpDir, '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--remote-debugging-port=0', `--user-data-dir=${profileDir}`], {
    cwd: tmpDir, detached: process.platform !== 'win32', env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.once('error', (error) => { childSpawnError = `${error.name}: ${error.message}`; });
  child.once('exit', (code, signal) => { childExit = { code, signal }; });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { childStderr = (childStderr + chunk).slice(-8_000); });
  await connectCdp();
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs; let last = null;
  while (Date.now() < deadline) {
    try { last = await evalJs(expression, Math.min(10_000, deadline - Date.now())); if (last) return last; }
    catch { /* Retry while React commits the transition. */ }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${label}; last value=${JSON.stringify(last)}`);
}

async function capture(width, height, mobile, filename) {
  await cdpCall('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  const image = await cdpCall('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  assert.ok(image.data, 'Chromium returned screenshot bytes');
  fs.writeFileSync(path.join(outputDir, filename), Buffer.from(image.data, 'base64'));
}

async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  for (const [id, handler] of pending) handler({ error: { message: `CDP session closed during teardown (${id})` } });
  pending.clear();
  if (!child) return;
  const process = child; child = null; const pid = process.pid;
  signalAppProcessTree(process, 'SIGTERM');
  const [leaderExited, groupExited] = await Promise.all([waitForExit(process, 5000), waitForProcessGroupExit(pid, 5000)]);
  if (!leaderExited || !groupExited) {
    signalAppProcessTree(process, 'SIGKILL');
    const [leaderKilled, groupKilled] = await Promise.all([waitForExit(process, 5000), waitForProcessGroupExit(pid, 5000)]);
    if (!leaderKilled || !groupKilled) throw new Error(`Electron process tree did not exit; pid=${pid}; groupStillExists=${processGroupExists(pid)}`);
  }
}

test.before(async () => { if (hasDisplay) await launchHarness(); });
test.after(async () => { await quitApp(); fs.rmSync(tmpDir, { recursive: true, force: true }); assert.equal(pageExceptions.length, 0, `Renderer exceptions: ${pageExceptions.slice(0, 4).join('\n')}`); });

test('Task Panel loading and settled empty states preserve one live region in real Electron', { skip: !hasDisplay, timeout: CDP_DEADLINE_MS }, async () => {
  const headSha = process.env.TASK_PANEL_EVIDENCE_HEAD_SHA;
  assert.match(headSha ?? '', /^[0-9a-f]{40}$/, 'evidence must be bound to exact PR head');
  fs.mkdirSync(outputDir, { recursive: true });
  assert.equal(await evalJs('window.__mountTaskPanelHarness()'), true, 'mount TaskPanel harness');
  const region = '[data-testid="task-panel-live-status"]';
  await waitFor(`document.querySelector(${JSON.stringify(region)})?.textContent.trim().length > 0`, 15_000, 'loading announcement');
  assert.equal(await evalJs(`document.querySelector(${JSON.stringify(region)})?.getAttribute('role')`), 'status');
  assert.equal(await evalJs(`document.querySelector(${JSON.stringify(region)})?.getAttribute('aria-live')`), 'polite');
  assert.equal(await evalJs(`document.querySelector(${JSON.stringify(region)})?.getAttribute('aria-atomic')`), 'true');
  assert.equal(await evalJs(`window.__taskPanelLiveRegion = document.querySelector(${JSON.stringify(region)}); !!window.__taskPanelLiveRegion`), true);
  assert.equal(await evalJs("document.querySelector('.task-list')?.getAttribute('aria-busy')"), 'true');
  assert.equal(await evalJs("document.querySelector('.btn.secondary')?.disabled"), true, 'refresh is disabled while loading');
  assert.equal(await evalJs("!!document.querySelector('.empty')"), false, 'visible empty state is withheld while loading');
  const loadingStyle = await evalJs(`(() => { const node = document.querySelector(${JSON.stringify(region)}); const rect = node.getBoundingClientRect(); const style = getComputedStyle(node); return { width: rect.width, height: rect.height, position: style.position, display: style.display, visibility: style.visibility }; })()`);
  assert.equal(loadingStyle.width, 1); assert.equal(loadingStyle.height, 1);
  assert.equal(loadingStyle.position, 'absolute'); assert.notEqual(loadingStyle.display, 'none'); assert.notEqual(loadingStyle.visibility, 'hidden');
  const horizontalOverflow = { loading: {}, error: {}, empty: {} };
  for (const viewport of [{ width: 1440, height: 900, mobile: false, key: 'desktop' }, { width: 390, height: 844, mobile: true, key: 'phone' }]) {
    await capture(viewport.width, viewport.height, viewport.mobile, `task-panel-loading-${viewport.key === 'desktop' ? 'desktop-1440x900' : 'mobile-390x844'}.png`);
    horizontalOverflow.loading[viewport.key] = await evalJs('document.documentElement.scrollWidth > window.innerWidth');
  }
  const loadingAx = await cdpCall('Accessibility.getFullAXTree');
  fs.writeFileSync(path.join(outputDir, 'task-panel-loading-ax-tree.json'), JSON.stringify(loadingAx.nodes ?? [], null, 2) + '\n');
  assert.equal(await evalJs('window.__failTaskPanelLoad()'), true, 'show a task load failure');
  await waitFor("!!document.querySelector('.task-panel__error[role=alert]')", 15_000, 'visible task load error alert');
  assert.equal(await evalJs("!!document.querySelector('.empty')"), false, 'load failure must not masquerade as a successful empty result');
  assert.equal(await evalJs(`document.querySelector(${JSON.stringify(region)})?.textContent.trim()`), '', 'the alert owns failure announcement without duplicating it in the polite status region');
  assert.equal(await evalJs("document.querySelector('.btn.secondary')?.disabled"), false, 'refresh remains available after failure');
  const errorAx = await cdpCall('Accessibility.getFullAXTree');
  const alertNodes = (errorAx.nodes ?? []).filter((node) => node.role?.value === 'alert');
  assert.equal(alertNodes.length, 1, 'Chromium accessibility tree exposes one alert for the failure');
  fs.writeFileSync(path.join(outputDir, 'task-panel-error-ax-tree.json'), JSON.stringify(errorAx.nodes ?? [], null, 2) + '\n');
  for (const viewport of [{ width: 1440, height: 900, mobile: false, key: 'desktop' }, { width: 390, height: 844, mobile: true, key: 'phone' }]) {
    await capture(viewport.width, viewport.height, viewport.mobile, `task-panel-error-${viewport.key === 'desktop' ? 'desktop-1440x900' : 'mobile-390x844'}.png`);
    horizontalOverflow.error[viewport.key] = await evalJs('document.documentElement.scrollWidth > window.innerWidth');
  }
  assert.equal(await evalJs('window.__settleTaskPanelLoad()'), true, 'settle the deferred loading fixture');
  await waitFor(`document.querySelector(${JSON.stringify(region)}) === window.__taskPanelLiveRegion && document.querySelector(${JSON.stringify(region)})?.textContent.trim().length > 0 && document.querySelector('.task-list')?.getAttribute('aria-busy') === 'false' && !!document.querySelector('.empty')`, 15_000, 'same live region with settled empty state');
  assert.equal(await evalJs(`document.querySelectorAll(${JSON.stringify(region)}).length`), 1, 'exactly one live-region node remains mounted');
  assert.equal(await evalJs("document.querySelector('.btn.secondary')?.disabled"), false, 'refresh is enabled after loading');
  const refreshLabel = await evalJs("document.querySelector('.btn.secondary')?.textContent.trim()");
  await evalJs("document.querySelector('.btn.secondary')?.click()");
  assert.equal(await evalJs('window.__getTaskPanelRefreshCount()'), 1, 'refresh remains actionable after load');
  const settled = await evalJs(`(() => { const node = document.querySelector(${JSON.stringify(region)}); const text = node.textContent.trim(); const empty = document.querySelector('.empty'); return { liveText: text, emptyVisible: !!empty && getComputedStyle(empty).display !== 'none', ariaBusy: document.querySelector('.task-list')?.getAttribute('aria-busy'), refreshLabel: document.querySelector('.btn.secondary')?.textContent.trim() }; })()`);
  assert.ok(settled.liveText.length > 0); assert.equal(settled.emptyVisible, true); assert.equal(settled.ariaBusy, 'false'); assert.equal(settled.refreshLabel, refreshLabel);
  const ax = await cdpCall('Accessibility.getFullAXTree');
  const statusNodes = (ax.nodes ?? []).filter((node) => node.role?.value === 'status');
  assert.equal(statusNodes.length, 1, 'Chromium accessibility tree contains exactly one status node');
  fs.writeFileSync(path.join(outputDir, 'task-panel-ax-tree.json'), JSON.stringify(ax.nodes ?? [], null, 2) + '\n');
  for (const viewport of [{ width: 1440, height: 900, mobile: false, key: 'desktop' }, { width: 390, height: 844, mobile: true, key: 'phone' }]) {
    await capture(viewport.width, viewport.height, viewport.mobile, `task-panel-empty-${viewport.key === 'desktop' ? 'desktop-1440x900' : 'mobile-390x844'}.png`);
    horizontalOverflow.empty[viewport.key] = await evalJs('document.documentElement.scrollWidth > window.innerWidth');
  }
  const evidence = {
    headSha, runtime: 'real Electron / Chromium DevTools Protocol', component: 'TaskPanel',
    states: ['initial loading', 'failed load with alert', 'settled empty result'],
    screenshots: [
      'task-panel-loading-desktop-1440x900.png', 'task-panel-loading-mobile-390x844.png',
      'task-panel-error-desktop-1440x900.png', 'task-panel-error-mobile-390x844.png',
      'task-panel-empty-desktop-1440x900.png', 'task-panel-empty-mobile-390x844.png',
    ],
    viewports: [{ width: 1440, height: 900 }, { width: 390, height: 844 }],
    liveRegionNodeStable: true, refreshLabelStable: true, refreshClickedAfterLoad: true,
    errorAlertCount: alertNodes.length,
    liveRegionNodeStable: true, refreshLabelStable: true, refreshClickedAfterLoad: true,\n    errorAlertCount: alertNodes.length,
    horizontalOverflow, chromiumStatusNodes: statusNodes.length, spokenScreenReaderAcceptance: false,
  };
  fs.writeFileSync(path.join(outputDir, 'task-panel-evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
});
