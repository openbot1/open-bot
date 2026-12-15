/**
 * Production-boundary integration for the renderer crash-report channel.
 *
 * The renderer runs in Electron with the BUILT production preload (not a
 * window.openBot mock). The harness main process registers the same guarded
 * IPC shape as main.ts with the real CrashCollector/CrashReportStore. A
 * source-contract test pins the production main.ts registration to that
 * guarded helper, payload bounds, and collector call.
 *
 * The Electron scenario verifies opt-in OFF creates no report; opt-in ON
 * persists a renderer-sourced, redacted report through contextBridge ->
 * ipcRenderer.invoke -> ipcMain.handle. It does not launch the full desktop
 * application or replace independent review of the production main process.
 *
 * Run: xvfb-run -a node --test tests/crash-report-renderer-ipc-v086.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const PRELOAD = path.join(REPO, 'apps', 'desktop', 'dist', 'main', 'preload.js');
const CRASH_CORE = path.join(REPO, 'packages', 'core', 'dist', 'crash', 'index.js');
const IPC_GUARD = path.join(REPO, 'apps', 'desktop', 'dist', 'main', 'ipcSenderGuard.js');
const RENDERER_CRASH_IPC = path.join(REPO, 'apps', 'desktop', 'dist', 'main', 'rendererCrashReportIpc.js');
const JS_TIMEOUT_MS = 15000;
const hasDisplay = Boolean(process.env.DISPLAY);
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-renderer-crash-ipc-'));
const crashDir = path.join(tmpDir, 'crash-reports');
const enabledFlagPath = path.join(tmpDir, 'crash-reporting-enabled');
const harnessPath = path.join(tmpDir, 'harness.html');
const USER_DATA_DIR = path.join(tmpDir, 'user-data');

let child = null;
let ws = null;
let primaryWsUrl = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readDevToolsPort() {
  let contents;
  try {
    contents = fs.readFileSync(path.join(USER_DATA_DIR, 'DevToolsActivePort'), 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }

  const [portLine, webSocketPath] = contents.split(/\r?\n/);
  if (!portLine || !webSocketPath) return null;
  if (!/^\d+$/.test(portLine)) {
    throw new Error('Chromium DevToolsActivePort contains a non-numeric port.');
  }
  const port = Number(portLine);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Chromium DevToolsActivePort contains an invalid TCP port: ${portLine}`);
  }
  if (!webSocketPath.startsWith('/devtools/browser/')) {
    throw new Error('Chromium DevToolsActivePort contains an invalid browser WebSocket path.');
  }
  return port;
}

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
      if (details) return reject(new Error('evaluate threw: ' + JSON.stringify(details).slice(0, 700)));
      resolve(message.result?.result?.value);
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
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') {
        pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1200));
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
      // Keep polling while the renderer initializes or reloads.
    }
    await sleep(250);
  }
  throw new Error('timed out waiting for ' + label + ' (last value: ' + JSON.stringify(last) + ')');
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  while (Date.now() < deadline) {
    try {
      const port = readDevToolsPort();
      if (port === null) {
        await sleep(250);
        continue;
      }
      const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      const page = targets.find((target) => target.type === 'page' && target.url.includes('harness.html') && !target.url.includes('secondary=1'));
      if (page) {
        pageUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // Electron may not have opened its DevTools endpoint yet.
    }
    await sleep(500);
  }
  assert.ok(pageUrl, 'CDP harness page did not appear within ' + (CDP_DEADLINE_MS / 1000) + 's');
  primaryWsUrl = pageUrl;
  await attachWs(pageUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
  await waitFor(
    'typeof window.openBot?.reportRendererError === "function"',
    30000,
    'production preload API to be exposed',
  );
}

async function disconnectCdp() {
  const current = ws;
  ws = null;
  pending.clear();
  if (!current) return;
  await new Promise((resolve) => {
    current.addEventListener('close', resolve, { once: true });
    try { current.close(); } catch { resolve(); }
  });
}

async function connectSecondaryCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let secondaryUrl = null;
  while (Date.now() < deadline) {
    try {
      const port = readDevToolsPort();
      if (port === null) {
        await sleep(250);
        continue;
      }
      const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      const page = targets.find((target) =>
        target.type === 'page' && target.url.includes('harness.html?secondary=1'),
      );
      if (page) {
        secondaryUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // Wait for the hidden secondary BrowserWindow to finish loading.
    }
    await sleep(250);
  }
  assert.ok(secondaryUrl, 'secondary Electron renderer did not appear in CDP');
  await disconnectCdp();
  await attachWs(secondaryUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
  await waitFor(
    'typeof window.openBot?.reportRendererError === "function"',
    30000,
    'production preload API in the secondary window',
  );
}

async function reconnectPrimaryCdp() {
  await disconnectCdp();
  assert.ok(primaryWsUrl, 'primary CDP websocket URL must be retained');
  await attachWs(primaryWsUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
  await waitFor(
    'typeof window.openBot?.reportRendererError === "function"',
    30000,
    'production preload API in the primary window',
  );
}

async function launchHarness() {
  for (const required of [ELECTRON, PRELOAD, CRASH_CORE, IPC_GUARD, RENDERER_CRASH_IPC]) {
    assert.ok(fs.existsSync(required), 'required built artifact is missing: ' + required);
  }

  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-renderer-crash-ipc-harness',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(harnessPath, '<!doctype html>\n<meta charset="utf-8">\n<title>Renderer crash IPC integration</title>\n<main>Renderer crash IPC integration harness</main>\n', 'utf8');

  const mainLines = [
    'const fs = require("node:fs");',
    'const path = require("node:path");',
    'const { pathToFileURL } = require("node:url");',
    'const { app, BrowserWindow, ipcMain } = require("electron");',
    'const { CrashCollector, CrashReportStore } = require(' + JSON.stringify(CRASH_CORE) + ');',
    'const { assertTrustedMainWindowIpcSender } = require(' + JSON.stringify(IPC_GUARD) + ');',
    'const { handleRendererCrashReport } = require(' + JSON.stringify(RENDERER_CRASH_IPC) + ');',
    'const PRELOAD = ' + JSON.stringify(PRELOAD) + ';',
    'const REPORT_DIR = ' + JSON.stringify(crashDir) + ';',
    'const ENABLED_FLAG = ' + JSON.stringify(enabledFlagPath) + ';',
    'const EXPECTED_RENDERER_URL = pathToFileURL(' + JSON.stringify(harnessPath) + ').href;',
    'let mainWindow = null;',
    'let secondaryWindow = null;',
    'const store = new CrashReportStore(REPORT_DIR);',
    'const collector = new CrashCollector({',
    '  store,',
    '  isEnabled: () => { try { return fs.readFileSync(ENABLED_FLAG, "utf8") === "true"; } catch { return false; } },',
    '  source: "main",',
    '  appVersion: "0.2.0-integration-test",',
    '  redactOpts: { homeDir: "/home/private-user", username: "private-user" },',
    '});',
    'ipcMain.handle("crash-report:renderer", (event, payload) => {',
    '  assertTrustedMainWindowIpcSender(event, mainWindow, EXPECTED_RENDERER_URL, "crash-report:renderer");',
    '  return handleRendererCrashReport(payload, collector);',
    '});',
    'app.whenReady().then(async () => {',
    '  mainWindow = new BrowserWindow({',
    '    width: 900,',
    '    height: 640,',
    '    show: true,',
    '    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false },',
    '  });',
    '  await mainWindow.loadFile(' + JSON.stringify(harnessPath) + ');',
    '  secondaryWindow = new BrowserWindow({ width: 900, height: 640, show: false, webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false } });',
    '  await secondaryWindow.loadURL(EXPECTED_RENDERER_URL + "?secondary=1");',
    '});',
  ];
  fs.writeFileSync(path.join(tmpDir, 'main.js'), mainLines.join('\n'), 'utf8');
  fs.writeFileSync(enabledFlagPath, 'false', 'utf8');

  fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  fs.rmSync(path.join(USER_DATA_DIR, 'DevToolsActivePort'), { force: true });
  child = spawn(ELECTRON, [tmpDir, '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + USER_DATA_DIR], {
    cwd: tmpDir,
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', () => {});
  child.stderr.on('data', () => {});
  await connectCdp();
}

async function quitHarness() {
  if (ws) {
    try { ws.close(); } catch { /* already closed */ }
    ws = null;
  }
  pending.clear();
  if (!child) return;
  const process = child;
  child = null;
  const exited = new Promise((resolve) => process.once('exit', resolve));
  process.kill('SIGTERM');
  await Promise.race([exited, sleep(5000).then(() => process.kill('SIGKILL'))]);
}

// Part A: pin production preload and main-process registration without DISPLAY.

test('wiring: production preload invokes the guarded renderer-crash IPC channel', () => {
  const preload = fs.readFileSync(path.join(REPO, 'apps/desktop/src/main/preload.ts'), 'utf8');
  const main = fs.readFileSync(path.join(REPO, 'apps/desktop/src/main/main.ts'), 'utf8');
  const handlerSource = fs.readFileSync(path.join(REPO, 'apps/desktop/src/main/rendererCrashReportIpc.ts'), 'utf8');

  assert.match(
    preload,
    /reportRendererError:\s*\(input\)\s*=>\s*ipcRenderer\.invoke\('crash-report:renderer',\s*input\)/,
  );
  assert.match(
    main,
    /ipcMain\.handle\(channel,\s*\(event,\s*\.\.\.args\)\s*=>\s*\{\s*assertTrustedMainWindowIpcSender\(event,\s*mainWindow,\s*expectedMainRendererUrl\(\),\s*channel\)/s,
    'main-window invoke registrations must validate the trusted top-level renderer',
  );

  assert.match(main, /import \{ handleRendererCrashReport \} from '\.\/rendererCrashReportIpc';/);
  const start = main.indexOf("registerMainWindowIpcHandler(\n    'crash-report:renderer'");
  assert.notEqual(start, -1, 'production main process must register crash-report:renderer');
  const handler = main.slice(start, start + 600);
  assert.match(handler, /handleRendererCrashReport\(payload,\s*getCrashCollector\(\)\)/);
  assert.match(handlerSource, /messageValue\.slice\(0,\s*65536\)/);
  assert.match(handlerSource, /stackValue\.slice\(0,\s*65536\)/);
  assert.match(handlerSource, /collector\.captureRendererError/);
  assert.match(handlerSource, /return \{ saved: report !== null/);
});

test('handler: bounds renderer payload and rejects empty or non-record input', () => {
  const { handleRendererCrashReport } = require(RENDERER_CRASH_IPC);
  let received = null;
  const collector = {
    captureRendererError(input) {
      received = input;
      return { id: 'report-test' };
    },
  };
  const oversized = 'x'.repeat(65540);

  assert.deepEqual(
    handleRendererCrashReport({ message: oversized, stack: oversized }, collector),
    { saved: true, id: 'report-test' },
  );
  assert.equal(received.message.length, 65536, 'message must be capped before collector use');
  assert.equal(received.stack.length, 65536, 'stack must be capped before collector use');

  assert.deepEqual(handleRendererCrashReport({ message: '  \t  ' }, collector), { saved: false });
  assert.deepEqual(handleRendererCrashReport(null, collector), { saved: false });
  assert.deepEqual(handleRendererCrashReport('not-an-object', collector), { saved: false });
});

test.before(async () => {
  if (!hasDisplay) return;
  await launchHarness();
});

test.after(async () => {
  await quitHarness();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, 'renderer threw: ' + pageExceptions.slice(0, 3).join('\n'));
});

test('renderer crash IPC: opt-in OFF stores nothing; opt-in ON persists a redacted renderer report', {
  skip: !hasDisplay,
  timeout: 90000,
}, async () => {
  const input = {
    message: 'Render failed at /home/private-user/project/private-chat.json api_key=superSecretValue123',
    stack: 'Error: render failed\n    at View (/home/private-user/project/private-chat.json:8:2)\nAuthorization: Bearer abc.def.ghi',
  };
  const invoke = '(async () => { try { return await window.openBot.reportRendererError(' +
    JSON.stringify(input) +
    '); } catch (error) { return { error: String(error?.message ?? error) }; } })()';

  const disabled = await evalJs(invoke);
  assert.deepEqual(disabled, { saved: false }, 'opt-in OFF must return saved:false through the real preload');
  assert.equal(fs.existsSync(crashDir), false, 'opt-in OFF must not create the report directory');

  await connectSecondaryCdp();
  const untrusted = await evalJs(invoke);
  assert.match(untrusted?.error ?? '', /Blocked IPC invocation from an untrusted renderer/);
  assert.equal(fs.existsSync(crashDir), false, 'a second BrowserWindow must not invoke privileged crash IPC');
  await reconnectPrimaryCdp();

  fs.writeFileSync(enabledFlagPath, 'true', 'utf8');
  const enabled = await evalJs(invoke);
  assert.equal(enabled?.saved, true, 'opt-in ON must save through real IPC; got ' + JSON.stringify(enabled));
  assert.equal(typeof enabled.id, 'string', 'saved report returns its local id');

  const reportPath = path.join(crashDir, enabled.id + '.json');
  assert.ok(fs.existsSync(reportPath), 'main-process collector must persist the report locally');
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

  assert.equal(report.source, 'renderer');
  assert.equal(report.kind, 'renderer-error');
  assert.equal(report.sent, false, 'crash reporting remains local-only');
  assert.equal(report.nodeVersion, undefined, 'renderer reports must not disclose the main Node version');
  assert.match(report.message, /<home>\/project\/private-chat\.json/);
  assert.match(report.message, /api_key=<redacted>/);
  assert.ok(!JSON.stringify(report).includes('/home/private-user'), 'home path must be redacted before persistence');
  assert.ok(!JSON.stringify(report).includes('superSecretValue123'), 'API key value must be redacted before persistence');
  assert.ok(!JSON.stringify(report).includes('abc.def.ghi'), 'bearer token must be redacted before persistence');
  assert.equal(fs.statSync(reportPath).mode & 0o777, 0o600, 'stored report permissions must remain private');
});
