/**
 * Real-Electron acceptance for the Run Replay responsive workspace.
 * Mounts the production component with sanitized local run-log fixtures.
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
const FIXTURE = path.join(REPO, 'tests', 'fixtures', 'run-replay-view-v1-harness.tsx');
const JS_TIMEOUT_MS = 15_000;
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-run-replay-v1-'));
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
      reject(new Error('CDP evaluate timed out: ' + expression.slice(0, 120)));
    }, JS_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error('CDP ' + (message.error.message ?? JSON.stringify(message.error))));
      const details = message.result?.exceptionDetails;
      if (details) return reject(new Error('evaluate threw: ' + JSON.stringify(details).slice(0, 500)));
      resolve(message.result?.result?.value);
    });
    ws.send(JSON.stringify({
      id, method: 'Runtime.evaluate',
      params: { expression, awaitPromise: true, returnByValue: true },
    }));
  });
}

function cdpCall(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('CDP ' + method + ' timed out'));
    }, JS_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error('CDP ' + (message.error.message ?? JSON.stringify(message.error))));
      resolve(message.result ?? {});
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function activateElement(selector, text = null) {
  const point = await evalJs(
    '(() => {'
    + 'const nodes = [...document.querySelectorAll(' + JSON.stringify(selector) + ')];'
    + 'const target = nodes.find((node) => ' + (text===null ? 'true' : 'node.textContent.includes(' + JSON.stringify(text) + ')') + ');'
    + 'if (!target) return null;'
    + 'target.scrollIntoView({ block: "center", inline: "center" });'
    + 'target.focus();'
    + 'const rect = target.getBoundingClientRect();'
    + 'return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, focused: document.activeElement === target };'
    + '})()',
  );
  assert.ok(point, 'interactive target exists: ' + selector);
  assert.equal(point.focused, true, 'interactive target receives focus: ' + selector);
  await cdpCall('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await cdpCall('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await cdpCall('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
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
    } catch { /* renderer may still be mounting */ }
    await sleep(250);
  }
  throw new Error('timed out waiting for ' + label + '; last=' + JSON.stringify(last));
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  let lastTargets = [];
  let lastFetchError = null;
  while (Date.now() < deadline) {
    if (childSpawnError || childExit) break;
    const port = cdpPort ?? readDevToolsPort(cdpUserDataDir);
    if (port === null) lastFetchError = 'DevToolsActivePort not published yet';
    else {
      cdpPort = port;
      try {
        const response = await fetch('http://127.0.0.1:' + port + '/json/list');
        if (!response.ok) lastFetchError = 'HTTP ' + response.status;
        else {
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
      'Run Replay harness page did not appear; port=' + (cdpPort ?? 'not-published') +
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
  assert.equal(await waitFor('typeof window.__mountRunReplayView === "function"', 30_000, 'Run Replay mount function'), true);
  assert.equal(await evalJs('window.__mountRunReplayView()'), true, 'mounting production RunReplayView');
  await waitFor('document.querySelectorAll(".run-replay-run-choice").length === 3', 15_000, 'run list to render');
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-run-replay-v1-harness', private: true, version: '0.0.0', main: 'main.js',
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
    '<title>Run Replay acceptance</title>',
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
  assert.ok(fs.existsSync(path.join(tmpDir, 'bundle.css')), 'esbuild emitted production component/global styles');

  fs.rmSync(path.join(cdpUserDataDir, 'DevToolsActivePort'), { force: true });
  childSpawnError = null;
  childExit = null;
  childStderr = '';
  cdpPort = null;
  child = spawn(ELECTRON, [
    tmpDir, '--no-sandbox', '--remote-debugging-port=0',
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
  for (const [id, handler] of pending) {
    handler({ error: { message: 'CDP session closed during Run Replay teardown (' + id + ')' } });
  }
  pending.clear();
  if (!child) return;
  const proc = child;
  child = null;
  const pid = proc.pid;
  signalAppProcessTree(proc, 'SIGTERM');
  let [leaderExited, groupExited] = await Promise.all([
    waitForExit(proc, 5_000),
    waitForProcessGroupExit(pid, 5_000),
  ]);
  if (!leaderExited || !groupExited) {
    signalAppProcessTree(proc, 'SIGKILL');
    [leaderExited, groupExited] = await Promise.all([
      waitForExit(proc, 5_000),
      waitForProcessGroupExit(pid, 5_000),
    ]);
  }
  if (!leaderExited || !groupExited) {
    throw new Error('Run Replay Electron process tree did not exit after SIGTERM/SIGKILL; ' +
      'pid=' + (pid ?? 'unknown') + '; leaderExitCode=' + proc.exitCode +
      '; leaderSignal=' + proc.signalCode + '; groupStillExists=' + processGroupExists(pid));
  }
}

async function captureViewport({ width, height, mobile, filename }) {
  await cdpCall('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile,
  });
  await sleep(300);
  const metrics = await evalJs(
    '(() => {'
    + 'const route = document.querySelector("[data-testid=run-replay-route]");'
    + 'const root = document.querySelector("[data-testid=run-replay-workspace]");'
    + 'const layout = root?.querySelector(".run-replay-layout");'
    + 'const selected = root?.querySelector(".run-replay-run-choice[aria-pressed=true]");'
    + 'const detail = root?.querySelector(".run-replay-detail");'
    + 'return { viewportWidth: window.innerWidth, viewportHeight: window.innerHeight, routeTag: route?.tagName ?? null, workspaceTag: root?.tagName ?? null, mainCount: document.querySelectorAll("main").length, routeWidth: route?.clientWidth ?? 0, routeScrollWidth: route?.scrollWidth ?? 0, rootWidth: root?.clientWidth ?? 0,'
    + 'rootScrollWidth: root?.scrollWidth ?? 0, layoutWidth: layout?.clientWidth ?? 0,'
    + 'layoutColumns: layout ? getComputedStyle(layout).gridTemplateColumns : "",'
    + 'selectedRun: selected?.textContent.trim() ?? "",'
    + 'runCount: root?.querySelectorAll(".run-replay-run-choice").length ?? 0,'
    + 'eventCount: root?.querySelectorAll(".run-replay-event").length ?? 0,'
    + 'detailWidth: detail?.clientWidth ?? 0, title: root?.querySelector("h2")?.textContent.trim() ?? "" };'
    + '})()',
  );
  assert.ok(metrics.rootWidth > 0 && metrics.routeWidth > 0, 'Run Replay route and workspace exist');
  assert.equal(metrics.viewportWidth, width, 'renderer viewport width matches requested size');
  assert.equal(metrics.viewportHeight, height, 'renderer viewport height matches requested size');
  assert.equal(metrics.routeTag, 'MAIN', 'App route is exposed as the primary main landmark');
  assert.equal(metrics.workspaceTag, 'DIV', 'Run Replay component is content inside the route landmark');
  assert.equal(metrics.mainCount, 1, 'Run Replay route exposes exactly one main landmark');
  assert.equal(metrics.runCount, 3, 'all fixture runs remain visible');
  assert.ok(metrics.selectedRun.includes('Paused deployment sequence'), 'selected run remains visibly identified');
  assert.ok(metrics.eventCount >= 3, 'event timeline renders selected-run fixtures');
  assert.ok(metrics.detailWidth > 0, 'event detail remains visible');
  assert.ok(
    metrics.rootScrollWidth <= metrics.rootWidth + 1 && metrics.routeScrollWidth <= metrics.routeWidth + 1,
    'Run Replay has no route-level horizontal overflow at ' + width + 'px: ' + JSON.stringify(metrics),
  );
  if (width <= 900) {
    assert.equal(
      metrics.layoutColumns.split(' ').filter(Boolean).length,
      1,
      'tablet/phone run selector stacks above event detail',
    );
  }
  if (process.env.RUN_REPLAY_EVIDENCE === '1') {
    const screenshot = await cdpCall('Page.captureScreenshot', { format: 'png' });
    const dir = path.join(REPO, 'artifacts', 'ui-acceptance', 'run-replay');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, filename), Buffer.from(screenshot.data, 'base64'));
  }
  return { ...metrics, screenshot: filename };
}

test.before(async () => {
  if (!hasDisplay) return;
  await launchHarness();
});

test.after(async () => {
  let teardownComplete = false;
  try {
    await quitHarness();
    teardownComplete = true;
  } finally {
    if (teardownComplete) fs.rmSync(tmpDir, { recursive: true, force: true });
    else console.error('[Run Replay Electron] preserving temporary profile because process-tree teardown did not complete: ' + tmpDir);
  }
  assert.equal(pageExceptions.length, 0, 'renderer exceptions: ' + pageExceptions.slice(0, 4).join('\\n'));
});

test('Run Replay supports focusable run selection, filtering and payload disclosure on desktop and phone', {
  skip: !hasDisplay,
}, async () => {
  await waitFor('document.querySelectorAll(".run-replay-event").length >= 6', 15_000, 'initial event list');
  await waitFor(
    'document.querySelector(".run-replay-announcement[role=status]")?.textContent.includes("7") && document.querySelector("[data-testid=runlog-verify]")?.textContent.includes("7")',
    10_000,
    'run hash verification result',
  );
  const initial = await evalJs(
    '(() => ({'
    + 'selected: document.querySelector(".run-replay-run-choice[aria-pressed=true]")?.textContent ?? "",'
    + 'verified: document.querySelector(".run-replay-announcement[role=status]")?.textContent ?? "",verificationDetail: document.querySelector("[data-testid=runlog-verify]")?.textContent ?? "",'
    + 'payloadButton: !!document.querySelector(".run-replay-event-actions button[aria-expanded=false]"),'
    + 'payloadLabel: document.querySelector(".run-replay-event-actions button[aria-expanded=false]")?.getAttribute("aria-label") ?? ""'
    + '}))()',
  );
  assert.ok(initial.selected.includes('Production workbench review'), 'first run is selected');
  assert.ok(initial.verified.includes('7'), 'hash verification result reaches the persistent status announcer');
  assert.ok(initial.verificationDetail.includes('7'), 'visible verification result remains available');
  const rawIdentifiersVisible = await evalJs(`(() => {
    const visible = document.body.innerText;
    return ['run-replay-selected-001', 'run-replay-completed-002', 'run-replay-paused-003', 'bot-workbench', 'bot-research', 'bot-automation']
      .some((identifier) => visible.includes(identifier));
  })()`);
  assert.equal(rawIdentifiersVisible, false, 'raw run and bot IDs are not exposed in the visible UI');

  // A late pause on run A must not refresh run A over a newly selected run B.
  await evalJs('window.__runReplayControl.deferPause = true; true');
  await activateElement('.run-replay-detail-toolbar button:nth-child(1)');
  await waitFor(
    'window.__runReplayControl.pendingPauseRunId === "run-replay-selected-001"',
    5_000,
    'pause IPC for the first run to become pending',
  );
  await activateElement('.run-replay-run-choice', 'Completed release audit');
  await waitFor(
    'document.querySelector(".run-replay-run-choice[aria-pressed=true]")?.textContent.includes("Completed release audit")',
    10_000,
    'second run selection before pause completes',
  );
  await waitFor(
    'document.querySelectorAll(".run-replay-event").length === 3',
    10_000,
    'second run event page to replace the first run',
  );
  await evalJs('window.__runReplayControl.resolvePause?.(); true');
  await sleep(400);
  const afterLatePause = await evalJs(
    '({ selected: document.querySelector(".run-replay-run-choice[aria-pressed=true]")?.textContent ?? "",'
    + 'notice: !!document.querySelector(".run-replay-notice"),'
    + 'firstRunEvents: [...document.querySelectorAll(".run-replay-event-description")].some((node) => node.textContent.includes("Production workbench review")) })',
  );
  assert.ok(afterLatePause.selected.includes('Completed release audit'), 'late pause does not change selected run');
  assert.equal(afterLatePause.notice, false, 'late pause does not announce success in another run');
  assert.equal(afterLatePause.firstRunEvents, false, 'late pause does not refresh run A into run B');

  // A late fork on run A must not hijack a newly selected run B.
  await activateElement('.run-replay-run-choice', 'Production workbench review');
  await waitFor(
    'document.querySelector(".run-replay-run-choice[aria-pressed=true]")?.textContent.includes("Production workbench review")',
    10_000,
    'return to first run before fork race',
  );
  await evalJs('window.__runReplayControl.deferFork = true; true');
  await activateElement('.run-replay-detail-toolbar button:nth-child(3)');
  await waitFor(
    'window.__runReplayControl.pendingForkRunId === "run-replay-selected-001"',
    5_000,
    'fork IPC for the first run to become pending',
  );
  await activateElement('.run-replay-run-choice', 'Completed release audit');
  await waitFor(
    'document.querySelector(".run-replay-run-choice[aria-pressed=true]")?.textContent.includes("Completed release audit")',
    10_000,
    'second run selection before fork completes',
  );
  await evalJs('window.__runReplayControl.resolveFork?.(); true');
  await sleep(400);
  const afterLateFork = await evalJs(
    '({ selected: document.querySelector(".run-replay-run-choice[aria-pressed=true]")?.textContent ?? "",'
    + 'notice: !!document.querySelector(".run-replay-notice") })',
  );
  assert.ok(afterLateFork.selected.includes('Completed release audit'), 'late fork does not hijack selected run');
  assert.equal(afterLateFork.notice, false, 'late fork does not announce against another run');
  await evalJs('window.__runReplayControl.deferPause = false; window.__runReplayControl.deferFork = false; true');

  assert.equal(initial.payloadButton, true, 'payload disclosure has a collapsed state');
  assert.ok(
    initial.payloadLabel.includes('run.started') && initial.payloadLabel.includes('#1'),
    'payload disclosure accessible name identifies its event type and sequence',
  );

  await activateElement('.run-replay-event-actions button[aria-expanded="false"]');
  await waitFor(
    '!!document.querySelector(".run-replay-event-actions button[aria-expanded=true]") && !!document.querySelector(".run-replay-event-payload")',
    5_000,
    'payload disclosure React state to commit',
  );
  const opened = await evalJs(
    '!!document.querySelector(".run-replay-event-actions button[aria-expanded=true]")'
    + ' && !!document.querySelector(".run-replay-event-payload")',
  );
  assert.equal(opened, true, 'payload handler expands the panel and exposes its state');

  await activateElement('.run-replay-filter', 'run.prompt');
  await waitFor(
    'document.querySelectorAll(".run-replay-event").length > 0 && !Array.from(document.querySelectorAll(".run-replay-event")).some((row) => row.querySelector(".run-replay-event-badge")?.textContent.trim() === "run.prompt")',
    10_000,
    'filtered run.prompt event to disappear',
  );
  const remainingPromptRows = await evalJs(
    'Array.from(document.querySelectorAll(".run-replay-event")).filter((row) => row.querySelector(".run-replay-event-badge")?.textContent.trim() === "run.prompt").length',
  );
  assert.equal(remainingPromptRows, 0, 'filtered run.prompt events are removed from the rendered event list');
  const remainingEventRows = await evalJs('document.querySelectorAll(".run-replay-event").length');
  assert.ok(remainingEventRows > 0, 'other event types remain after filtering');

  await activateElement('.run-replay-run-choice', 'Paused deployment sequence');
  await waitFor(
    'document.querySelector(".run-replay-run-choice[aria-pressed=true]")?.textContent.includes("Paused deployment sequence")',
    10_000,
    'paused run selection state to commit',
  );
  const selectedAlternate = await evalJs(
    'document.querySelector(".run-replay-run-choice[aria-pressed=true]")?.textContent.includes("Paused deployment sequence") === true',
  );
  assert.equal(selectedAlternate, true, 'run selector handler updates the selected state');
  await waitFor(
    'document.querySelectorAll(".run-replay-event").length >= 3'
    + ' && document.querySelector(".run-replay-announcement[role=status]")?.textContent.includes("4") && document.querySelector("[data-testid=runlog-verify]")?.textContent.includes("4")',
    10_000,
    'paused run events and verification to finish loading',
  );

  const pauseResume = await evalJs(
    '(() => {'
    + 'const buttons = [...document.querySelectorAll(".run-replay-detail-toolbar button")];'
    + 'return {'
    + 'pauseDisabled: buttons[0]?.disabled ?? null,'
    + 'resumeEnabled: buttons[1] ? !buttons[1].disabled : false,'
    + 'toolbarButtonCount: buttons.length'
    + '};'
    + '})()',
  );
  assert.equal(pauseResume.toolbarButtonCount >= 2, true, 'pause and resume controls are rendered');
  assert.equal(pauseResume.pauseDisabled, true, 'paused run cannot be paused again');
  assert.equal(pauseResume.resumeEnabled, true, 'paused run exposes its resume operation');

  await cdpCall('Page.enable');
  const desktop = await captureViewport({
    width: 1440, height: 900, mobile: false,
    filename: 'run-replay-desktop-1440x900.png',
  });
  const phone = await captureViewport({
    width: 390, height: 844, mobile: true,
    filename: 'run-replay-phone-390x844.png',
  });
  await cdpCall('Emulation.clearDeviceMetricsOverride');

  if (process.env.RUN_REPLAY_EVIDENCE === '1') {
    const dir = path.join(REPO, 'artifacts', 'ui-acceptance', 'run-replay');
    fs.writeFileSync(path.join(dir, 'run-replay-evidence.json'), JSON.stringify({
      revision: process.env.RUN_REPLAY_HEAD_SHA || null,
      surface: 'Run Replay',
      captures: { desktop, phone },
      assertions: {
        desktopViewportMatches: desktop.viewportWidth === 1440 && desktop.viewportHeight === 900,
        phoneViewportMatches: phone.viewportWidth === 390 && phone.viewportHeight === 844,
        singleRouteMainLandmark: desktop.routeTag === 'MAIN' && phone.routeTag === 'MAIN'
          && desktop.workspaceTag === 'DIV' && phone.workspaceTag === 'DIV'
          && desktop.mainCount === 1 && phone.mainCount === 1,
        rawRunAndBotIdentifiersHidden: rawIdentifiersVisible === false,
        runSelectionWorks: selectedAlternate === true,
        payloadDisclosureWorks: opened === true,
        payloadDisclosureName: initial.payloadLabel.includes('run.started') && initial.payloadLabel.includes('#1'),
        mobileLayoutStacks: phone.layoutColumns.split(' ').filter(Boolean).length === 1,
        noHorizontalOverflow: desktop.rootScrollWidth <= desktop.rootWidth + 1
          && desktop.routeScrollWidth <= desktop.routeWidth + 1
          && phone.rootScrollWidth <= phone.rootWidth + 1
          && phone.routeScrollWidth <= phone.routeWidth + 1,
      },
    }, null, 2) + '\n', 'utf8');
  }
});

test('Run Replay exposes independent verification and replay failures without leaking credentials', {
  skip: !hasDisplay,
}, async () => {
  await evalJs('window.__runReplayControl.failVerification = true; window.__runReplayControl.failReplay = true; true');
  await activateElement('.run-replay-run-choice', 'Production workbench review');

  await waitFor(
    '!!document.querySelector("[data-testid=runlog-verification-error]")',
    10_000,
    'verification error feedback',
  );
  await waitFor(
    '!!document.querySelector("[data-testid=runlog-replay-error-collapsed]")',
    10_000,
    'collapsed replay error feedback',
  );
  const collapsedReplayError = await evalJs('(() => ({' +
    'text: document.querySelector("[data-testid=runlog-replay-error-collapsed]")?.textContent.trim() ?? "",' +
    'role: document.querySelector("[data-testid=runlog-replay-error-collapsed]")?.getAttribute("role") ?? "",' +
    'targetExists: !!document.querySelector("#run-replay-summary"),' +
    'targetHidden: document.querySelector("#run-replay-summary")?.hidden ?? false,' +
    'expanded: document.querySelector("button[aria-controls=run-replay-summary]")?.getAttribute("aria-expanded") ?? ""' +
  '}))()');
  assert.equal(collapsedReplayError.text, '<redacted>', 'replay errors are visible before expanding the disclosure');
  assert.equal(collapsedReplayError.role, 'alert', 'collapsed replay failure is announced as an alert');
  assert.equal(collapsedReplayError.targetExists, true, 'aria-controls has a real target while collapsed');
  assert.equal(collapsedReplayError.targetHidden, true, 'the persistent replay target is visually collapsed');
  assert.equal(collapsedReplayError.expanded, 'false', 'the collapsed toggle exposes its state');
  await activateElement('button[aria-controls="run-replay-summary"]');
  await waitFor(
    '!!document.querySelector("#run-replay-summary [data-testid=runlog-replay-error]")',
    10_000,
    'replay error feedback',
  );

  const feedback = await evalJs('(() => ({' +
    'verification: document.querySelector("[data-testid=runlog-verification-error]")?.textContent.trim() ?? "",' +
    'replay: document.querySelector("#run-replay-summary [data-testid=runlog-replay-error]")?.textContent.trim() ?? "",' +
    'summaryHidden: document.querySelector("#run-replay-summary")?.hidden ?? true,' +
    'replayExpanded: document.querySelector("button[aria-controls=run-replay-summary]")?.getAttribute("aria-expanded") ?? "",' +
    'collapsedReplayErrorPresent: !!document.querySelector("[data-testid=runlog-replay-error-collapsed]"),' +
    'verificationRole: document.querySelector("[data-testid=runlog-verification-error]")?.getAttribute("role") ?? "",' +
    'replayRole: document.querySelector("#run-replay-summary [data-testid=runlog-replay-error]")?.getAttribute("role") ?? "",' +
    'announcement: document.querySelector(".run-replay-announcement")?.textContent ?? ""' +
  '}))()');

  assert.equal(feedback.verification, '<redacted>', 'verification error is redacted');
  assert.equal(feedback.replay, '<redacted>', 'replay error is redacted');
  assert.equal(feedback.summaryHidden, false, 'the expanded replay region is visible when it reports an error');
  assert.equal(feedback.replayExpanded, 'true', 'the replay disclosure exposes its expanded state');
  assert.equal(feedback.collapsedReplayErrorPresent, false, 'expanded panel takes over from collapsed replay feedback');
  assert.equal(feedback.announcement.includes('<redacted>'), false, 'alert details are not duplicated into the polite live region');
  assert.equal(feedback.verificationRole, 'alert', 'verification error is announced');
  assert.equal(feedback.replayRole, 'alert', 'replay error is announced');
  assert.equal(await evalJs("document.body.innerText.includes('sk-live-run-replay-fixture-secret') || document.body.innerText.includes('fake-run-replay-token')"), false, 'raw credentials are not rendered');
});
