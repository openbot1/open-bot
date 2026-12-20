import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { createCdpHarness } from './cdp-wait.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = process.platform === 'win32'
  ? path.join(REPO, 'node_modules', 'electron', 'dist', 'electron.exe')
  : process.platform === 'darwin'
    ? path.join(REPO, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
    : path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const SCREENSHOT_DIR = path.join(REPO, 'artifacts', 'ui-acceptance');
const hasDisplay = process.platform !== 'linux' || Boolean(process.env.DISPLAY);
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-fleet-audit-renderer-'));
const userDataDir = path.join(tmpDir, 'user-data');
let child = null;
let childSpawnError = null;
let ws = null;
let cdp = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readDevToolsPort(directory) {
  try {
    const contents = fs.readFileSync(path.join(directory, 'DevToolsActivePort'), 'utf8');
    const port = Number.parseInt(contents.split(/\r?\n/, 1)[0] ?? '', 10);
    return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null;
  } catch {
    return null;
  }
}

async function waitForPort() {
  const deadline = Date.now() + 45_000;
  let lastError = null;
  while (Date.now() < deadline) {
    if (childSpawnError) throw new Error('Electron failed to spawn: ' + childSpawnError.message);
    if (child && child.exitCode !== null) {
      throw new Error('Electron exited before CDP was ready (code=' + child.exitCode + ')');
    }
    try {
      const port = await readDevToolsPort(userDataDir);
      if (port !== null) {
        const response = await fetch('http://127.0.0.1:' + port + '/json/list');
        if (response.ok) {
          const targets = await response.json();
          const page = targets.find((target) => target.type === 'page' && target.url.includes('harness.html'));
          if (page) return page.webSocketDebuggerUrl;
        } else {
          lastError = 'HTTP ' + response.status;
        }
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await sleep(250);
  }
  throw new Error('Fleet audit renderer CDP target did not appear: ' + (lastError ?? 'no page target'));
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-fleet-audit-renderer-harness',
    private: true,
    version: '0.0.0',
    main: 'main.cjs',
  }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.cjs'), [
    "const { app, BrowserWindow } = require('electron');",
    "const path = require('node:path');",
    "app.whenReady().then(() => {",
    "  const win = new BrowserWindow({ width: 1280, height: 900, webPreferences: { contextIsolation: true, nodeIntegration: false } });",
    "  win.loadFile(path.join(__dirname, 'harness.html'));",
    "});",
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), [
    '<!doctype html>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Fleet audit renderer acceptance</title>',
    '<link rel="stylesheet" href="./styles.css">',
    '<link rel="stylesheet" href="./bundle.css">',
    '<div id="root"></div>',
    '<script src="./bundle.js"></script>',
  ].join('\n'), 'utf8');
  fs.copyFileSync(
    path.join(REPO, 'apps/desktop/src/renderer/styles.css'),
    path.join(tmpDir, 'styles.css'),
  );
  await build({
    entryPoints: [path.join(REPO, 'tests/fixtures/fleet-console-audit-renderer-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: path.join(tmpDir, 'bundle.js'),
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  assert.ok(fs.existsSync(ELECTRON), 'Electron runtime binary is missing: ' + ELECTRON);
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.rmSync(path.join(userDataDir, 'DevToolsActivePort'), { force: true });
  const args = [tmpDir, '--remote-debugging-port=0', '--user-data-dir=' + userDataDir];
  if (process.platform === 'linux') args.splice(1, 0, '--no-sandbox');
  childSpawnError = null;
  child = spawn(ELECTRON, args, {
    cwd: tmpDir,
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.once('error', (error) => { childSpawnError = error; });
  child.stderr.on('data', () => {});
  const pageUrl = await waitForPort();
  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('Fleet audit renderer CDP websocket failed to open'));
  });
  cdp = createCdpHarness((payload) => ws?.send(payload));
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    cdp.handleMessage(message);
  };
  await cdp.cdpCall('Runtime.enable');
  await cdp.waitFor('typeof window.__mountFleetAudit === "function"', 30_000, 'Fleet audit harness registration');
}

async function quitHarness() {
  if (ws) {
    try { ws.close(); } catch { /* already closed */ }
    ws = null;
  }
  if (!child) return;
  const proc = child;
  child = null;
  const hasExited = () => proc.exitCode !== null || proc.signalCode !== null;
  const waitExit = async (ms) => {
    if (hasExited()) return true;
    return Promise.race([
      new Promise((resolve) => proc.once('exit', () => resolve(true))),
      sleep(ms).then(() => false),
    ]);
  };
  if (!hasExited()) proc.kill('SIGTERM');
  if (!await waitExit(5_000) && !hasExited()) {
    proc.kill('SIGKILL');
    await waitExit(3_000);
  }
}

async function captureScreenshot(name, width, height) {
  const result = await cdp.cdpCall('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  }, 15_000);
  const bytes = Buffer.from(result.data, 'base64');
  assert.equal(bytes.readUInt32BE(16), width, 'screenshot width: ' + name);
  assert.equal(bytes.readUInt32BE(20), height, 'screenshot height: ' + name);
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  fs.writeFileSync(path.join(SCREENSHOT_DIR, name), bytes);
}

async function setViewport(width, height) {
  await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
}

test('Fleet audit tab renders correlated and unresolved transactions without raw detail', { skip: !hasDisplay }, async () => {
  try {
    await launchHarness();
    assert.equal(await cdp.evalJsStrict('window.__mountFleetAudit()'), true);
    await cdp.waitFor('document.querySelectorAll(".fleet-console-tab").length === 7', 10_000, 'Fleet Console tabs');
    assert.equal(await cdp.evalJsStrict(`(() => {
      const first = document.getElementById('fleet-console-tab-bots');
      if (!first || first.getAttribute('role') !== 'tab' || first.getAttribute('aria-selected') !== 'true' || first.tabIndex !== 0) return false;
      const panel = document.getElementById('fleet-console-tab-panel');
      return Boolean(panel && panel.getAttribute('role') === 'tabpanel' && panel.getAttribute('aria-labelledby') === first.id && first.getAttribute('aria-controls') === panel.id);
    })()`), true, 'Fleet tabs and the selected panel must have reciprocal ARIA relationships');

    await cdp.evalJsStrict(`(() => {
      const first = document.getElementById('fleet-console-tab-bots');
      first.focus();
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
      return true;
    })()`);
    await cdp.waitFor('document.activeElement?.id === "fleet-console-tab-audit" && document.getElementById("fleet-console-tab-audit")?.getAttribute("aria-selected") === "true"', 5_000, 'End moves focus and selection to Audit');
    await cdp.evalJsStrict(`(() => {
      const last = document.getElementById('fleet-console-tab-audit');
      last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
      return true;
    })()`);
    await cdp.waitFor('document.activeElement?.id === "fleet-console-tab-bots" && document.getElementById("fleet-console-tab-bots")?.getAttribute("aria-selected") === "true"', 5_000, 'Home moves focus and selection to Bots');

    assert.equal(await cdp.evalJsStrict(`(() => {
      const tab = Array.from(document.querySelectorAll('.fleet-console-tab'))
        .find((element) => /audit/i.test(element.textContent || ''));
      if (!tab) return false;
      tab.click();
      return true;
    })()`), true);
    await cdp.waitFor('Array.from(document.querySelectorAll(".fleet-console-tab")).some((tab) => /audit/i.test(tab.textContent || "") && tab.getAttribute("aria-selected") === "true")', 5_000, 'Audit tab selection');
    await cdp.waitFor('document.querySelectorAll(".fleet-console-audit-event").length === 3', 15_000, 'three fixture audit events');
    await cdp.waitFor('document.querySelector(".fleet-console-audit-phase[data-phase=unresolved]") !== null', 5_000, 'unresolved transaction phase');
    await cdp.waitFor('document.querySelector("[role=status]")?.textContent?.includes("verified")', 5_000, 'hash-chain verification status');

    const state = await cdp.evalJsStrict(`(() => {
      const body = document.body.innerText;
      return {
        eventCount: document.querySelectorAll('.fleet-console-audit-event').length,
        applied: document.querySelectorAll('.fleet-console-audit-phase[data-phase="applied"]').length,
        resolvedRequested: document.querySelectorAll('.fleet-console-audit-phase[data-phase="requested"]').length,
        unresolved: document.querySelectorAll('.fleet-console-audit-phase[data-phase="unresolved"]').length,
        alertCount: document.querySelectorAll('[role="alert"]').length,
        verificationStatusCount: document.querySelectorAll('[role="status"]').length,
        hasCommittedId: body.includes('tx-committed'),
        hasUnresolvedId: body.includes('tx-unresolved'),
        hasActor: body.includes('operator-two'),
        hasTarget: body.includes('workspace:beta'),
        leaksRawDetail: /DO_NOT_RENDER|private\\//.test(body),
        auditCalls: window.__getFleetAuditCalls().filter((call) => call.channel === 'fleet:audit').length,
        verifyCalls: window.__getFleetAuditCalls().filter((call) => call.channel === 'fleet:audit-verify').length,
      };
    })()`);
    assert.equal(state.eventCount, 3);
    assert.equal(state.applied, 1);
    assert.equal(state.resolvedRequested, 1);
    assert.equal(state.unresolved, 1);
    assert.equal(state.alertCount, 1, 'one summary alert should announce unresolved transactions');
    assert.equal(state.verificationStatusCount, 1, 'successful verification uses a status, not an alert');
    assert.equal(state.hasCommittedId, true);
    assert.equal(state.hasUnresolvedId, true);
    assert.equal(state.hasActor, true);
    assert.equal(state.hasTarget, true);
    assert.equal(state.leaksRawDetail, false, 'raw audit detail/secrets must not reach the DOM');
    assert.equal(state.auditCalls, 1);
    assert.equal(state.verifyCalls, 1);

    await setViewport(1280, 900);
    await cdp.evalJsStrict('document.querySelector(".fleet-console-audit-event")?.scrollIntoView({ block: "start" })');
    await sleep(150);
    await captureScreenshot('fleet-audit-transactions-desktop.png', 1280, 900);

    await setViewport(390, 844);
    await sleep(200);
    const mobile = await cdp.evalJsStrict('({ viewport: document.documentElement.clientWidth, page: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) })');
    assert.equal(mobile.page, mobile.viewport, 'mobile audit view must not overflow horizontally');
    await captureScreenshot('fleet-audit-transactions-mobile.png', 390, 844);

    fs.writeFileSync(path.join(SCREENSHOT_DIR, 'fleet-audit-transactions-manifest.json'), JSON.stringify({
      fixture: 'deterministic, local-only Fleet audit transaction records',
      workflowCommit: process.env.GITHUB_SHA ?? null,
      platform: process.platform,
      screenshots: ['fleet-audit-transactions-desktop.png', 'fleet-audit-transactions-mobile.png'],
      assertions: state,
    }, null, 2) + '\n', 'utf8');
  } finally {
    await quitHarness();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
