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
const FIXTURE = path.join(REPO, 'tests', 'fixtures', 'event-stream-workspace-v1-harness.tsx');
const EVENT_STREAM_LOCALES = ['en', 'es', 'fr', 'ja', 'vi', 'zh'].map((locale) => JSON.parse(
  fs.readFileSync(path.join(REPO, 'apps', 'desktop', 'src', 'renderer', 'i18n', 'locales', locale + '.json'), 'utf8'),
));
const LOCALIZED_EVENT_STREAM_LABELS = Object.freeze({
  unnamedRun: new Set(EVENT_STREAM_LOCALES.map((locale) => locale['eventStream.unnamedRun'])),
  hiddenRunTitle: new Set(EVENT_STREAM_LOCALES.map((locale) => locale['eventStream.hiddenRunTitle'])),
  unknownStatus: new Set(EVENT_STREAM_LOCALES.map((locale) => locale['eventStream.status.unknown'])),
  running: new Set(EVENT_STREAM_LOCALES.map((locale) => locale['eventStream.status.running'])),
  runCompleted: new Set(EVENT_STREAM_LOCALES.map((locale) => locale['eventStream.eventType.runCompleted'])),
  toolCall: new Set(EVENT_STREAM_LOCALES.map((locale) => locale['eventStream.eventType.toolCall'])),
});
const hasDisplay = Boolean(process.env.DISPLAY);
const JS_TIMEOUT_MS = 15_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-event-stream-v1-'));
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
      reject(new Error('CDP evaluate timed out after ' + JS_TIMEOUT_MS + 'ms: ' + expression.slice(0, 120)));
    }, JS_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error('CDP ' + (message.error.message ?? JSON.stringify(message.error))));
      const details = message.result?.exceptionDetails;
      if (details) return reject(new Error('evaluate threw: ' + JSON.stringify(details).slice(0, 500)));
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
      reject(new Error('CDP ' + method + ' timed out after ' + JS_TIMEOUT_MS + 'ms'));
    }, JS_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error('CDP ' + (message.error.message ?? JSON.stringify(message.error))));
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

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evalJs(expression);
      if (last) return last;
    } catch {
      // The renderer may still be mounting.
    }
    await sleep(250);
  }
  throw new Error('timed out waiting for ' + label + '; last=' + JSON.stringify(last));
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  let lastFetchError = null;
  let lastTargets = [];
  while (Date.now() < deadline) {
    if (childSpawnError || childExit) break;
    const port = cdpPort ?? readDevToolsPort(cdpUserDataDir);
    if (port === null) {
      lastFetchError = 'DevToolsActivePort not published';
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
    throw new Error(
      'Event Stream harness page did not appear; port=' + (cdpPort ?? 'not-published') +
      '; pid=' + (child?.pid ?? 'unknown') +
      '; spawnError=' + (childSpawnError ?? 'none') +
      '; exit=' + (childExit ? JSON.stringify(childExit) : 'still-running') +
      '; lastFetchError=' + (lastFetchError ?? 'none') +
      '; targets=' + JSON.stringify(lastTargets) +
      '; stderrTail=' + (childStderr.trim().slice(-3000) || '<empty>'),
    );
  }
  await attachWs(pageUrl);
  await cdpCall('Runtime.enable');
  await waitFor('typeof window.__mountEventStreamView === "function"', 30_000, 'fixture mount function');
  assert.equal(await evalJs('window.__mountEventStreamView()'), true, 'mounting production EventStreamView');
  await waitFor('document.querySelectorAll("[data-testid=event-stream-event]").length === 13', 20_000, 'all fixture events to render');
  await waitFor('document.querySelectorAll("[data-testid=event-stream-run-chip] .event-stream-run-chip__title").length === 6', 8_000, 'six run titles after metadata loads');
  const visibleRunTitles = JSON.parse(await evalJs('JSON.stringify([...document.querySelectorAll("[data-testid=event-stream-run-chip] .event-stream-run-chip__title")].map((title) => title.textContent))'));
  assert.ok(
    visibleRunTitles.some((title) => LOCALIZED_EVENT_STREAM_LABELS.unnamedRun.has(title)),
    'whitespace-only run title uses a shipped localized unnamed label; visible titles: ' + JSON.stringify(visibleRunTitles),
  );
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
    name: 'open-bot-event-stream-v1-harness',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.js'), [
    "const { app, BrowserWindow } = require('electron');",
    "const path = require('node:path');",
    "app.whenReady().then(() => {",
    "  const win = new BrowserWindow({ width: 1440, height: 900, webPreferences: { contextIsolation: true, nodeIntegration: false } });",
    "  win.loadFile(path.join(__dirname, 'harness.html'));",
    "});",
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), [
    '<!doctype html>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Event Stream acceptance</title>',
    '<link rel="stylesheet" href="./bundle.css">',
    '<div id="root"></div>',
    '<script src="./bundle.js"></script>',
  ].join('\n'), 'utf8');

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
  assert.ok(fs.existsSync(path.join(tmpDir, 'bundle.css')), 'esbuild emitted global and route CSS');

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

async function setInput(selector, value) {
  const expression = '(() => { const input = document.querySelector(' + JSON.stringify(selector) +
    '); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set; ' +
    'if (!input || !setter) return false; setter.call(input, ' + JSON.stringify(value) +
    '); input.dispatchEvent(new Event("input", { bubbles: true })); return true; })()';
  return evalJs(expression);
}

async function captureViewport({ width, height, mobile, filename, expectedResult }) {
  await cdpCall('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(250);
  const metrics = await evalJs('(() => {'
    + ' const root = document.querySelector("[data-testid=event-stream-view]");'
    + ' const data = root?.querySelector(".event-stream-data");'
    + ' const overview = data?.querySelector(":scope > .event-stream-overview");'
    + ' const empty = data?.querySelector(":scope > .event-stream-empty");'
    + ' const events = data?.querySelector(":scope > .event-stream-events");'
    + ' const next = empty || events;'
    + ' const dataStyle = data ? getComputedStyle(data) : null;'
    + ' const overviewRect = overview?.getBoundingClientRect();'
    + ' const nextRect = next?.getBoundingClientRect();'
    + ' return {'
    + ' viewportWidth: window.innerWidth, viewportHeight: window.innerHeight, rootTag: root?.tagName ?? null,'
    + ' mainCount: document.querySelectorAll("main").length, rootWidth: root?.clientWidth ?? 0,'
    + ' rootScrollWidth: root?.scrollWidth ?? 0, bodyScrollWidth: document.body.scrollWidth,'
    + ' eventCount: root?.querySelectorAll("[data-testid=event-stream-event]").length ?? 0,'
    + ' resultKind: empty ? "empty" : events ? "events" : null,'
    + ' dataDisplay: dataStyle?.display ?? null, dataFlexDirection: dataStyle?.flexDirection ?? null,'
    + ' dataRowGapPx: dataStyle ? Number.parseFloat(dataStyle.rowGap) : null,'
    + ' overviewToResultGapPx: overviewRect && nextRect ? Math.round((nextRect.top - overviewRect.bottom) * 100) / 100 : null,'
    + ' title: root?.querySelector("h2")?.textContent.trim() ?? ""'
    + ' }; })()');
  assert.ok(metrics.rootWidth > 0, 'Event Stream root exists');
  assert.equal(metrics.viewportWidth, width);
  assert.equal(metrics.viewportHeight, height);
  assert.equal(metrics.rootTag, 'MAIN', 'route has a primary main landmark');
  assert.equal(metrics.mainCount, 1, 'route has one main landmark');
  assert.equal(metrics.resultKind, expectedResult, 'overview is followed by the expected empty or event result');
  assert.equal(metrics.dataDisplay, 'flex', 'result wrapper creates an explicit flex formatting context');
  assert.equal(metrics.dataFlexDirection, 'column', 'overview and result stack vertically');
  const expectedGap = width <= 600 ? 13 : 18;
  assert.equal(metrics.dataRowGapPx, expectedGap, 'computed inner result gap matches the responsive route spacing token');
  assert.ok(
    metrics.overviewToResultGapPx !== null && Math.abs(metrics.overviewToResultGapPx - expectedGap) < 0.5,
    'measured overview-to-' + expectedResult + ' gap is ' + expectedGap + 'px: ' + JSON.stringify(metrics),
  );
  if (expectedResult === 'events') {
    assert.equal(metrics.eventCount, 13, 'all 13 fixture events render');
  } else {
    assert.equal(metrics.eventCount, 0, 'empty state has no event cards');
  }
  assert.ok(metrics.rootScrollWidth <= metrics.rootWidth + 1, 'route content has no horizontal overflow: ' + JSON.stringify(metrics));
  assert.ok(metrics.bodyScrollWidth <= width + 1, 'document has no horizontal overflow: ' + JSON.stringify(metrics));

  if (process.env.EVENT_STREAM_EVIDENCE === '1') {
    const screenshot = await cdpCall('Page.captureScreenshot', { format: 'png' });
    const artifactsDir = path.join(REPO, 'artifacts', 'ui-acceptance', 'event-stream');
    fs.mkdirSync(artifactsDir, { recursive: true });
    fs.writeFileSync(path.join(artifactsDir, filename), Buffer.from(screenshot.data, 'base64'));
  }
  return { ...metrics, file: filename };
}

test.before(async () => {
  if (!hasDisplay) return;
  await launchHarness();
});

test.after(async () => {
  await quitHarness();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, 'renderer exceptions: ' + pageExceptions.slice(0, 4).join('\n'));
});

test('Event Stream preserves filters and run selection, and fits real Electron desktop and phone viewports', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs('document.querySelectorAll("[data-testid=event-stream-run-chip]").length'), 6);
  assert.equal(await evalJs('document.querySelectorAll("[data-testid=event-stream-event]").length'), 13);
  assert.notEqual(await evalJs('document.querySelector("[data-testid=event-stream-run-chip] .event-stream-run-chip__title")?.textContent'), '<redacted>',
    'sensitive run title uses a localized explanation instead of a technical sentinel');
  assert.equal(await evalJs('[...document.querySelectorAll("[data-testid=event-stream-run-chip]")].some((chip) => chip.textContent.includes("Archived run 10"))'), false);
  assert.equal(await evalJs('(() => { const button = document.querySelector("[data-testid=event-stream-show-older-runs]"); if (!button) return false; button.click(); return true; })()'), true);
  await waitFor('document.querySelectorAll("[data-testid=event-stream-run-chip]").length === 12 && [...document.querySelectorAll("[data-testid=event-stream-run-chip]")].some((chip) => chip.textContent.includes("Archived run 7"))', 8_000, 'first older-run page');
  assert.equal(await evalJs('(() => { const button = document.querySelector("[data-testid=event-stream-show-older-runs]"); if (!button) return false; button.click(); return true; })()'), true);
  await waitFor('document.querySelectorAll("[data-testid=event-stream-run-chip]").length === 13 && [...document.querySelectorAll("[data-testid=event-stream-run-chip]")].some((chip) => chip.textContent.includes("Archived run 10"))', 8_000, 'last older runs');
  const visibleRunMetas = JSON.parse(await evalJs('JSON.stringify([...document.querySelectorAll("[data-testid=event-stream-run-chip] .event-stream-run-chip__meta")].map((meta) => meta.textContent))'));
  assert.ok(
    visibleRunMetas.some((meta) => [...LOCALIZED_EVENT_STREAM_LABELS.unknownStatus].some((label) => meta.startsWith(label))),
    'unrecognized run status uses a shipped localized fallback instead of a raw enum; visible metadata: ' + JSON.stringify(visibleRunMetas),
  );
  assert.equal(await evalJs('(() => { const chip = [...document.querySelectorAll("[data-testid=event-stream-run-chip]")].find((item) => item.textContent.includes("Archived run 10")); if (!chip) return false; chip.click(); return true; })()'), true, 'an older run can be selected');
  await waitFor('[...document.querySelectorAll("[data-testid=event-stream-run-chip]")].some((chip) => chip.textContent.includes("Archived run 10") && chip.getAttribute("aria-pressed") === "true")', 8_000, 'older run selected');
  assert.equal(await evalJs('(() => { const button = document.querySelector("[data-testid=event-stream-show-fewer-runs]"); if (!button) return false; button.click(); return true; })()'), true);
  await waitFor('document.querySelectorAll("[data-testid=event-stream-run-chip]").length === 7 && [...document.querySelectorAll("[data-testid=event-stream-run-chip]")].some((chip) => chip.textContent.includes("Archived run 10") && chip.getAttribute("aria-pressed") === "true")', 8_000, 'selected older run remains pinned after collapsing');

  assert.equal(await evalJs('(() => { const chip = [...document.querySelectorAll("[data-testid=event-stream-run-chip]")].find((item) => item.textContent.includes("Archived run 10")); if (!chip) return false; chip.click(); return true; })()'), true, 'pinned older run can be unselected');
  await waitFor('document.querySelectorAll("[data-testid=event-stream-run-chip]").length === 6 && ![...document.querySelectorAll("[data-testid=event-stream-run-chip]")].some((chip) => chip.textContent.includes("Archived run 10"))', 8_000, 'collapse back to recent runs after deselection');
  assert.equal(await evalJs('["run-stream-active-001", "run-stream-completed-002", "run-stream-paused-003"].some((id) => document.documentElement.innerHTML.includes(id))'), false, 'internal run identifiers must not appear in rendered DOM text or attributes');
  assert.equal(await evalJs('document.querySelector("[data-testid=event-stream-event]")?.getAttribute("data-event-type")'), 'run.completed', 'the newest event is presented first');
  const completedEventLabel = await evalJs('document.querySelector("[data-testid=event-stream-event] .event-stream-event__type")?.textContent');
  assert.ok(LOCALIZED_EVENT_STREAM_LABELS.runCompleted.has(completedEventLabel), 'known event enum is translated using a shipped locale label: ' + completedEventLabel);
  const currentRunMetas = JSON.parse(await evalJs('JSON.stringify([...document.querySelectorAll("[data-testid=event-stream-run-chip] .event-stream-run-chip__meta")].map((meta) => meta.textContent))'));
  assert.ok(
    currentRunMetas.some((meta) => [...LOCALIZED_EVENT_STREAM_LABELS.running].some((label) => meta.startsWith(label))),
    'known run status uses a shipped localized label: ' + JSON.stringify(currentRunMetas),
  );
  const toolCallOptionLabel = await evalJs('[...document.querySelectorAll("[data-testid=event-stream-type-filter] option")].find((option) => option.value === "tool.call")?.textContent');
  assert.ok(LOCALIZED_EVENT_STREAM_LABELS.toolCall.has(toolCallOptionLabel), 'type filter option uses a shipped localized label: ' + toolCallOptionLabel);
  const completedSummaryLabels = JSON.parse(await evalJs('JSON.stringify([...document.querySelectorAll(".event-stream-type-summary__name")].map((label) => label.textContent))'));
  assert.ok(completedSummaryLabels.some((label) => LOCALIZED_EVENT_STREAM_LABELS.runCompleted.has(label)), 'event type summary uses a shipped localized label: ' + JSON.stringify(completedSummaryLabels));
  assert.equal(await evalJs('[...document.querySelectorAll(".event-stream-event__type")].some((label) => label.textContent.includes("run.completed"))'), false, 'raw event enum tokens are not rendered as visible labels');
  assert.equal(await evalJs('[...document.querySelectorAll(".event-stream-bucket time")].every((time) => Number.isFinite(Date.parse(time.getAttribute("datetime"))))'), true, 'malformed timeline buckets are discarded before ISO date rendering');
  assert.ok(await evalJs('document.querySelector("[data-testid=event-stream-run-chip] .event-stream-run-chip__title")?.textContent.trim().length > 4'), 'sensitive title is described with a localized label');
  assert.equal(await evalJs('document.documentElement.innerHTML.includes("ghp_abcdefghijklmnopqrstuvwxyz123456")'), false, 'raw GitHub-token run title never enters the rendered DOM');
  assert.ok(await evalJs('document.querySelector("[data-testid=event-stream-view]")?.textContent.includes("Production workbench review")'));
  const eventRunTitles = JSON.parse(await evalJs('JSON.stringify([...new Set([...document.querySelectorAll("[data-testid=event-stream-event-run-title]")].map((label) => label.textContent.trim()))])'));
  assert.ok(eventRunTitles.includes("Completed release audit"), 'cross-run cards identify the completed source run by its human-readable title');
  assert.ok(eventRunTitles.includes("Paused deployment sequence"), 'cross-run cards identify the paused source run by its human-readable title');
  assert.ok([...LOCALIZED_EVENT_STREAM_LABELS.hiddenRunTitle].some((label) => eventRunTitles.includes(label)), 'sensitive source-run titles use the localized redacted label');
  assert.equal(await evalJs('[...document.querySelectorAll("[data-testid=event-stream-event]")].every((card) => card.querySelector("[data-testid=event-stream-event-run-title]")?.textContent.trim().length > 0)'), true, 'each event card has a safe run attribution, including missing metadata fallbacks');
  assert.ok(await evalJs('Array.from(document.querySelectorAll("[data-testid=event-stream-overview] .event-stream-metric__value")).some((value) => value.textContent.replace(/[^0-9]/g, "").includes("1210"))'), 'token count is rendered with locale-aware digit grouping');

  assert.equal(await evalJs('(() => { const select = document.querySelector("[data-testid=event-stream-type-filter]"); if (!select) return false; select.value = "tool.call"; select.dispatchEvent(new Event("change", { bubbles: true })); return true; })()'), true, 'type filter is interactive');
  await waitFor('document.querySelectorAll("[data-testid=event-stream-event]").length === 2 && [...document.querySelectorAll("[data-testid=event-stream-event]")].every((item) => item.getAttribute("data-event-type") === "tool.call")', 8_000, 'filtered tool calls');
  assert.equal(await evalJs('(() => { const select = document.querySelector("[data-testid=event-stream-type-filter]"); select.value = ""; select.dispatchEvent(new Event("change", { bubbles: true })); return true; })()'), true);
  await waitFor('document.querySelectorAll("[data-testid=event-stream-event]").length === 13', 8_000, 'all events after type filter reset');

  assert.equal(await evalJs('(() => { const button = [...document.querySelectorAll("[data-testid=event-stream-run-chip]")].find((item) => item.textContent.includes("Paused deployment sequence")); if (!button) return false; button.click(); return true; })()'), true, 'run selection control is available');
  await waitFor('(() => { const chip = [...document.querySelectorAll("[data-testid=event-stream-run-chip]")].find((item) => item.textContent.includes("Paused deployment sequence")); const cards = [...document.querySelectorAll("[data-testid=event-stream-event]")]; const text = cards.map((item) => item.textContent).join(" "); return chip?.getAttribute("aria-pressed") === "true" && cards.length === 3 && text.includes("Paused deployment sequence") && !text.includes("Production workbench review") && !text.includes("Completed release audit"); })()', 8_000, 'single-run selection and pressed state');

  assert.equal(await setInput('[data-testid="event-stream-search"]', 'Paused deployment sequence'), true);
  await waitFor('document.querySelectorAll("[data-testid=event-stream-event]").length === 1', 8_000, 'search filter');
  assert.ok(await evalJs('document.querySelector("[data-testid=event-stream-event]")?.textContent.includes("Paused deployment sequence")'));

  assert.equal(await setInput('[data-testid="event-stream-search"]', ''), true);
  await waitFor('document.querySelectorAll("[data-testid=event-stream-event]").length === 3', 8_000, 'selected run after search reset');
  assert.equal(await evalJs('(() => { const button = [...document.querySelectorAll("[data-testid=event-stream-run-chip]")].find((item) => item.textContent.includes("Paused deployment sequence")); if (!button) return false; button.click(); return true; })()'), true, 'selected run control remains available');
  await waitFor('(() => { const chip = [...document.querySelectorAll("[data-testid=event-stream-run-chip]")].find((item) => item.textContent.includes("Paused deployment sequence")); return chip?.getAttribute("aria-pressed") === "false" && document.querySelectorAll("[data-testid=event-stream-event]").length === 13; })()', 8_000, 'all event cards after clearing filters');

  await cdpCall('Accessibility.enable');
  const axResponse = await cdpCall('Accessibility.getFullAXTree');
  const axNodes = Array.isArray(axResponse.nodes) ? axResponse.nodes : [];
  const accessibilityTree = axNodes.filter((node) => !node.ignored).map((node) => ({
    role: node.role?.value ?? '',
    name: node.name?.value ?? '',
    focusable: node.properties?.some((property) => property.name === 'focusable' && property.value?.value === true) ?? false,
  }));
  const hasNamedMain = accessibilityTree.some((node) => node.role === 'main' && node.name.trim().length > 0);
  const hasNamedSearch = accessibilityTree.some((node) => node.role === 'searchbox' && node.name.trim().length > 0);
  const hasNamedTypeFilter = accessibilityTree.some((node) => node.role === 'combobox' && node.name.trim().length > 0);
  const namedButtonCount = accessibilityTree.filter((node) => node.role === 'button' && node.name.trim().length > 0).length;
  assert.ok(hasNamedMain, 'Chromium AX tree has a named main landmark');
  assert.ok(hasNamedSearch, 'Chromium AX tree exposes a named event search');
  assert.ok(hasNamedTypeFilter, 'Chromium AX tree exposes a named event-type filter');
  assert.ok(namedButtonCount >= 4, 'run selectors and page controls have accessible button names');

  if (process.env.EVENT_STREAM_EVIDENCE === '1') {
    const artifactsDir = path.join(REPO, 'artifacts', 'ui-acceptance', 'event-stream');
    fs.mkdirSync(artifactsDir, { recursive: true });
    fs.writeFileSync(
      path.join(artifactsDir, 'event-stream-ax-tree.json'),
      JSON.stringify(accessibilityTree, null, 2),
      'utf8',
    );
  }


  await cdpCall('Page.enable');
  const desktop = await captureViewport({
    width: 1440, height: 900, mobile: false,
    filename: 'event-stream-desktop-1440x900.png', expectedResult: 'events',
  });
  const phone = await captureViewport({
    width: 390, height: 844, mobile: true,
    filename: 'event-stream-phone-390x844.png', expectedResult: 'events',
  });

  assert.equal(await setInput('[data-testid="event-stream-search"]', '__event_stream_empty_layout_probe__'), true);
  await waitFor(
    'document.querySelectorAll("[data-testid=event-stream-event]").length === 0'
      + ' && !!document.querySelector("[data-testid=event-stream-empty]")',
    8_000,
    'empty result state for spacing measurement',
  );
  const emptyDesktop = await captureViewport({
    width: 1440, height: 900, mobile: false,
    filename: 'event-stream-empty-desktop-1440x900.png', expectedResult: 'empty',
  });
  const emptyPhone = await captureViewport({
    width: 390, height: 844, mobile: true,
    filename: 'event-stream-empty-phone-390x844.png', expectedResult: 'empty',
  });
  await cdpCall('Emulation.clearDeviceMetricsOverride');

  if (process.env.EVENT_STREAM_EVIDENCE === '1') {
    const artifactsDir = path.join(REPO, 'artifacts', 'ui-acceptance', 'event-stream');
    fs.writeFileSync(
      path.join(artifactsDir, 'event-stream-evidence.json'),
      JSON.stringify({
        revision: process.env.EVENT_STREAM_HEAD_SHA || null,
        view: 'Event Stream',
        captures: { desktop, phone, emptyDesktop, emptyPhone },
        layoutSpacing: {
          desktopGapPx: desktop.overviewToResultGapPx,
          phoneGapPx: phone.overviewToResultGapPx,
          emptyDesktopGapPx: emptyDesktop.overviewToResultGapPx,
          emptyPhoneGapPx: emptyPhone.overviewToResultGapPx,
          computedDesktopRowGapPx: desktop.dataRowGapPx,
          computedPhoneRowGapPx: phone.dataRowGapPx,
          computedEmptyDesktopRowGapPx: emptyDesktop.dataRowGapPx,
          computedEmptyPhoneRowGapPx: emptyPhone.dataRowGapPx,
        },
        accessibility: {
          chromiumAccessibilityTree: 'captured',
          nodeCount: accessibilityTree.length,
          namedMain: hasNamedMain,
          namedSearch: hasNamedSearch,
          namedTypeFilter: hasNamedTypeFilter,
          namedButtonCount,
          spokenScreenReaderAcceptance: false,
        },
        assertions: {
          desktopViewportMatches: desktop.viewportWidth === 1440 && desktop.viewportHeight === 900,
          phoneViewportMatches: phone.viewportWidth === 390 && phone.viewportHeight === 844,
          singleRouteMainLandmark: desktop.mainCount === 1 && phone.mainCount === 1,
          runSelectionWorks: true,
          typeFilterWorks: true,
          searchFilterWorks: true,
          accessibilityTreeCaptured: accessibilityTree.length > 0,
          labelledSearchAndTypeFilter: hasNamedSearch && hasNamedTypeFilter,
          namedRunControls: namedButtonCount >= 4,
          noHorizontalOverflow: desktop.rootScrollWidth <= desktop.rootWidth + 1
            && phone.rootScrollWidth <= phone.rootWidth + 1
            && emptyDesktop.rootScrollWidth <= emptyDesktop.rootWidth + 1
            && emptyPhone.rootScrollWidth <= emptyPhone.rootWidth + 1
            && desktop.bodyScrollWidth <= 1440 + 1
            && phone.bodyScrollWidth <= 390 + 1
            && emptyDesktop.bodyScrollWidth <= 1440 + 1
            && emptyPhone.bodyScrollWidth <= 390 + 1,
          resultWrapperUsesColumnFlex: [desktop, phone, emptyDesktop, emptyPhone].every(
            (capture) => capture.dataDisplay === 'flex' && capture.dataFlexDirection === 'column',
          ),
          overviewToEventsSpacingDesktop: desktop.dataRowGapPx === 18 && Math.abs(desktop.overviewToResultGapPx - 18) < 0.5,
          overviewToEventsSpacingPhone: phone.dataRowGapPx === 13 && Math.abs(phone.overviewToResultGapPx - 13) < 0.5,
          overviewToEmptySpacingDesktop: emptyDesktop.dataRowGapPx === 18 && Math.abs(emptyDesktop.overviewToResultGapPx - 18) < 0.5,
          overviewToEmptySpacingPhone: emptyPhone.dataRowGapPx === 13 && Math.abs(emptyPhone.overviewToResultGapPx - 13) < 0.5,
        },
      }, null, 2),
      'utf8',
    );
  }
});