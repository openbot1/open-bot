/**
 * Real-Electron acceptance for the Trace Inspector responsive surface.
 * Mounts the production TraceView component with sanitised local trace fixtures;
 * no provider, network, or real workspace data is used.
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
const FIXTURE = path.join(REPO, 'tests', 'fixtures', 'trace-view-v1-harness.tsx');
const TRACE_REDACTION_MESSAGES = ['en', 'es', 'fr', 'ja', 'vi', 'zh'].map((locale) => {
  const dictionary = JSON.parse(fs.readFileSync(
    path.join(REPO, 'apps', 'desktop', 'src', 'renderer', 'i18n', 'locales', locale + '.json'),
    'utf8',
  ));
  return dictionary['trace.redactedError'];
}).filter((message) => typeof message === 'string' && message.length > 0);
const JS_TIMEOUT_MS = 15_000;
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-trace-view-v1-'));
const bundlePath = path.join(tmpDir, 'bundle.js');
const cdpUserDataDir = path.join(tmpDir, 'electron-cdp-profile');
fs.mkdirSync(cdpUserDataDir, { recursive: true });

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

function cdpCall(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP ${method} timed out after ${JS_TIMEOUT_MS}ms`));
    }, JS_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP ${message.error.message ?? JSON.stringify(message.error)}`));
      resolve(message.result ?? {});
    });
    ws.send(JSON.stringify({ id, method, params }));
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
          const targets = await response.json();
          lastTargets = Array.isArray(targets)
            ? targets.slice(0, 8).map((item) => ({ type: item.type, url: item.url }))
            : [];
          const page = Array.isArray(targets)
            ? targets.find((item) => item.type === 'page' && item.url.includes('harness.html'))
            : null;
          if (page) { pageUrl = page.webSocketDebuggerUrl; break; }
        }
      } catch (error) {
        lastFetchError = error.name + ': ' + error.message;
      }
    }
    await sleep(400);
  }
  if (!pageUrl) {
    const stderrTail = childStderr.trim().slice(-3000) || '<empty>';
    throw new Error(
      'Trace harness page did not appear; port=' + (cdpPort ?? 'not-published') +
      '; pid=' + (child?.pid ?? 'unknown') +
      '; spawnError=' + (childSpawnError ?? 'none') +
      '; exit=' + (childExit ? JSON.stringify(childExit) : 'still-running') +
      '; lastFetchError=' + (lastFetchError ?? 'none') +
      '; targets=' + JSON.stringify(lastTargets) +
      '; stderrTail=' + stderrTail,
    );
  }
  await attachWs(pageUrl);
  await cdpCall('Runtime.enable');
  const mounted = await waitFor('typeof window.__mountTraceView === "function"', 30_000, 'trace harness mount function');
  assert.equal(mounted, true);
  assert.equal(await evalJs('window.__mountTraceView()'), true, 'mounting production TraceView');
  await waitFor('!!document.querySelector("[data-testid=trace-view] .trace-list__button")', 15_000, 'trace list to render');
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

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-trace-view-v1-harness',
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
  win.loadFile(path.join(__dirname, 'harness.html'));
});
`, 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Trace Inspector acceptance</title>
<link rel="stylesheet" href="./bundle.css">
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');

  await build({
    entryPoints: [FIXTURE],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  assert.ok(fs.existsSync(path.join(tmpDir, 'bundle.css')), 'esbuild emitted the production component and global styles');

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
  child.once('error', (error) => { childSpawnError = error.name + ': ' + error.message; });
  child.once('exit', (code, signal) => { childExit = { code, signal }; });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { childStderr = (childStderr + chunk).slice(-8000); });
  await connectCdp();
}

async function quitHarness() {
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
      // Renderer can still be mounting.
    }
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${label}; last=${JSON.stringify(last)}`);
}

async function captureViewport({ width, height, mobile, filename }) {
  await cdpCall('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile,
  });
  await sleep(250);
  const metrics = await evalJs(`(() => {
    const root = document.querySelector('[data-testid="trace-view"]');
    const list = root?.querySelector('.trace-span-list');
    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      rootTag: root?.tagName ?? null,
      mainCount: document.querySelectorAll('main').length,
      rootWidth: root?.clientWidth ?? 0,
      rootScrollWidth: root?.scrollWidth ?? 0,
      spanListWidth: list?.clientWidth ?? 0,
      spanListScrollWidth: list?.scrollWidth ?? 0,
      spanCards: root?.querySelectorAll('.trace-span').length ?? 0,
      timelineBars: root?.querySelectorAll('.trace-timeline__bar').length ?? 0,
      title: root?.querySelector('h2')?.textContent.trim() ?? '',
    };
  })()`);
  assert.ok(metrics.rootWidth > 0, 'TraceView root exists');
  assert.equal(metrics.viewportWidth, width, `renderer viewport width matches requested ${width}px`);
  assert.equal(metrics.viewportHeight, height, `renderer viewport height matches requested ${height}px`);
  assert.equal(metrics.rootTag, 'MAIN', 'Trace Inspector is exposed as the primary main landmark');
  assert.equal(metrics.mainCount, 1, 'Trace Inspector exposes exactly one main landmark');
  assert.equal(metrics.spanCards, 7, 'all seven span detail cards render');
  assert.equal(metrics.timelineBars, 7, 'all seven spans have a timeline bar');
  assert.ok(
    metrics.rootScrollWidth <= metrics.rootWidth + 1,
    `TraceView does not overflow at ${width}px: ${JSON.stringify(metrics)}`,
  );
  assert.ok(
    metrics.spanListScrollWidth <= metrics.spanListWidth + 1,
    `span list does not overflow at ${width}px: ${JSON.stringify(metrics)}`,
  );

  if (process.env.TRACE_VIEW_EVIDENCE === '1') {
    const screenshot = await cdpCall('Page.captureScreenshot', { format: 'png' });
    const artifactsDir = path.join(REPO, 'artifacts', 'ui-acceptance', 'trace-inspector');
    fs.mkdirSync(artifactsDir, { recursive: true });
    fs.writeFileSync(path.join(artifactsDir, filename), Buffer.from(screenshot.data, 'base64'));
  }
  return { ...metrics, file: filename };
}

async function captureLoadingStatusAccessibility() {
  await cdpCall('Accessibility.enable');
  const ax = await cdpCall('Accessibility.getFullAXTree');
  await cdpCall('DOM.enable');
  const documentNode = await cdpCall('DOM.getDocument', { depth: 0, pierce: true });
  const target = await cdpCall('DOM.querySelector', {
    nodeId: documentNode.root.nodeId,
    selector: '[data-testid="trace-loading-announcement"]',
  });
  assert.ok(target.nodeId, 'persistent Trace loading announcement remains mounted');
  const described = await cdpCall('DOM.describeNode', { nodeId: target.nodeId });
  const statusNode = (ax.nodes ?? []).find((node) => node.backendDOMNodeId === described.node.backendNodeId);
  assert.equal(statusNode?.role?.value, 'status', 'Trace loading announcement maps to AX status');
  const property = (name) => statusNode.properties?.find((item) => item.name === name)?.value?.value;
  assert.equal(property('live'), 'polite');
  assert.equal(property('atomic'), true);
  return { statusNodeCount: (ax.nodes ?? []).filter((node) => node.role?.value === 'status').length, statusNode };
}

test.before(async () => {
  if (!hasDisplay) return;
  await launchHarness();
});

test.after(async () => {
  await quitHarness();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 4).join('\n')}`);
});

test('Trace Inspector renders every span and stays readable on desktop and phone', { skip: !hasDisplay }, async () => {
  const accessibility = await captureLoadingStatusAccessibility();
  assert.equal(await evalJs(`(() => {
    const button = document.querySelector('.trace-list__button');
    if (!button) return false;
    button.focus();
    button.click();
    return document.activeElement === button;
  })()`), true, 'opening the fixture trace from its focused row');
  await waitFor('document.querySelectorAll(".trace-span").length === 7', 15_000, 'seven span detail rows');
  assert.ok(await evalJs('document.body.textContent.includes("Read workspace files")'));
  assert.ok(await evalJs('document.body.textContent.includes("Policy check")'));
  assert.ok(await evalJs('document.body.textContent.includes("Optional remote lookup")'));
  const displayedSpanText = await evalJs('document.querySelector(".trace-span-list")?.textContent ?? ""');
  assert.ok(TRACE_REDACTION_MESSAGES.some((message) => displayedSpanText.includes(message)), 'persisted span secrets use the selected locale redaction copy');
  for (const raw of [
    "TRACE_GH_TOKEN_12345678901234567890",
    "eyJabcdefghijk.abcdefghijk.abcdefghijk",
    "ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890",
    "AKIAABCDEFGHIJKLMNOP",
  ]) {
    assert.ok(!displayedSpanText.includes(raw), 'persisted span credential never reaches the renderer: ' + raw);
  }
  assert.ok(displayedSpanText.includes("Read workspace files"), 'ordinary trace content remains visible after redaction');

  assert.equal(await evalJs(`(() => {
    const back = document.querySelector('.trace-detail__toolbar .btn');
    if (!back) return false;
    back.click();
    return true;
  })()`), true, 'returning to trace list is available');
  await waitFor('document.activeElement?.classList.contains("trace-list__button")', 3_000, 'focus restored to the trace row that opened detail');
  const restoredFocus = await evalJs('({ className: document.activeElement?.className ?? "", tag: document.activeElement?.tagName ?? "" })');
  assert.equal(restoredFocus.tag, 'BUTTON');
  assert.ok(String(restoredFocus.className).includes('trace-list__button'), 'focus returns to the opening trace row');
  await evalJs('document.querySelector(".trace-list__button")?.click()');
  await waitFor('document.querySelectorAll(".trace-span").length === 7', 5_000, 'reopen selected trace after focus assertion');

  await cdpCall('Page.enable');
  const desktop = await captureViewport({
    width: 1440,
    height: 900,
    mobile: false,
    filename: 'trace-inspector-desktop-1440x900.png',
  });
  const phone = await captureViewport({
    width: 390,
    height: 844,
    mobile: true,
    filename: 'trace-inspector-phone-390x844.png',
  });
  await cdpCall('Emulation.clearDeviceMetricsOverride');

  if (process.env.TRACE_VIEW_EVIDENCE === '1') {
    const artifactsDir = path.join(REPO, 'artifacts', 'ui-acceptance', 'trace-inspector');
    fs.writeFileSync(
      path.join(artifactsDir, 'trace-inspector-evidence.json'),
      JSON.stringify({
        revision: process.env.TRACE_VIEW_HEAD_SHA || null,
        view: 'Trace Inspector',
        captures: { desktop, phone },
        accessibility,
        assertions: {
          desktopViewportMatches: desktop.viewportWidth === 1440 && desktop.viewportHeight === 900,
          phoneViewportMatches: phone.viewportWidth === 390 && phone.viewportHeight === 844,
          focusRestoredToOpeningTrace: String(restoredFocus.className).includes('trace-list__button'),
          sevenSpansPresent: desktop.spanCards === 7 && phone.spanCards === 7,
          noHorizontalOverflow: desktop.rootScrollWidth <= desktop.rootWidth + 1
            && desktop.spanListScrollWidth <= desktop.spanListWidth + 1
            && phone.rootScrollWidth <= phone.rootWidth + 1
            && phone.spanListScrollWidth <= phone.spanListWidth + 1,
        },
      }, null, 2),
      'utf8',
    );
  }
});
