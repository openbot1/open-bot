import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createCdpHarness } from './cdp-wait.mjs';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';
import { readDevToolsPort } from '../scripts/ci/read-devtools-active-port.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = process.platform === 'win32'
  ? path.join(REPO, 'node_modules', 'electron', 'dist', 'electron.exe')
  : process.platform === 'darwin'
    ? path.join(REPO, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
    : path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const hasDisplay = process.platform !== 'linux' || Boolean(process.env.DISPLAY);
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-eval-harness-renderer-'));
const userDataDir = path.join(tmpDir, 'user-data');
let child = null;
let ws = null;
const pageExceptions = [];
const cdp = createCdpHarness((text) => ws?.send(text));
const { evalJs, evalJsStrict, waitFor } = cdp;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const bodyHas = (value) => 'document.body.textContent.includes(' + JSON.stringify(value) + ')';

function attachWs(pageUrl) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(pageUrl);
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('Eval Harness CDP websocket failed to open'));
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') {
        pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1000));
        return;
      }
      cdp.handleMessage(message);
    };
  });
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  while (Date.now() < deadline) {
    try {
      const port = readDevToolsPort(userDataDir);
      if (port !== null) {
        const response = await fetch('http://127.0.0.1:' + port + '/json/list');
        if (response.ok) {
          const targets = await response.json();
          const page = targets.find((item) => item.type === 'page' && item.url.includes('harness.html'));
          if (page) { pageUrl = page.webSocketDebuggerUrl; break; }
        }
      }
    } catch {
      // Chromium may briefly hold DevToolsActivePort while replacing it.
    }
    await sleep(250);
  }
  assert.ok(pageUrl, 'Eval Harness renderer target did not appear');
  await attachWs(pageUrl);
  cdp.send('Runtime.enable');
  await waitFor('typeof window.__mountEvalHarness === "function"', 30_000, 'Eval Harness mock mount');
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-eval-harness-renderer',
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
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), [
    '<!doctype html>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
    '<title>Eval Harness renderer acceptance</title>',
    '<link rel="stylesheet" href="./app.css">',
    '<link rel="stylesheet" href="./component.css">',
    '<div id="root"></div>',
    '<script src="./bundle.js"></script>',
  ].join('\n'), 'utf8');
  fs.copyFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), path.join(tmpDir, 'app.css'));
  fs.copyFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/EvalHarnessView.css'), path.join(tmpDir, 'component.css'));

  await build({
    entryPoints: [path.join(REPO, 'tests/fixtures/eval-harness-professional-renderer-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: path.join(tmpDir, 'bundle.js'),
    loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  assert.ok(fs.existsSync(ELECTRON), 'Electron runtime binary is missing: ' + ELECTRON);
  fs.rmSync(path.join(userDataDir, 'DevToolsActivePort'), { force: true });
  const args = [
    ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    '--remote-debugging-port=0',
    '--user-data-dir=' + userDataDir,
  ];
  child = spawn(ELECTRON, [tmpDir, ...args], {
    cwd: tmpDir,
    detached: process.platform !== 'win32',
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', () => {});
  await connectCdp();
}

async function quitApp() {
  if (ws) {
    try { ws.close(); } catch { /* already closed */ }
    ws = null;
  }
  cdp.clearPending();
  if (!child) return;
  const proc = child;
  child = null;
  const waitExit = async (ms) => {
    if (proc.exitCode !== null || proc.signalCode !== null) return true;
    return Promise.race([
      new Promise((resolve) => proc.once('exit', () => resolve(true))),
      sleep(ms).then(() => false),
    ]);
  };
  if (proc.exitCode === null && proc.signalCode === null) {
    if (process.platform === 'win32') proc.kill('SIGTERM');
    else {
      try { process.kill(-proc.pid, 'SIGTERM'); }
      catch { proc.kill('SIGTERM'); }
    }
  }
  if (!await waitExit(5_000) && proc.exitCode === null && proc.signalCode === null) {
    if (process.platform === 'win32') proc.kill('SIGKILL');
    else {
      try { process.kill(-proc.pid, 'SIGKILL'); }
      catch { proc.kill('SIGKILL'); }
    }
    await waitExit(3_000);
  }
}

async function setViewport(width, height) {
  await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width <= 520,
  });
  await sleep(80);
  return evalJsStrict('({ width: window.innerWidth, scrollWidth: document.documentElement.scrollWidth })');
}

test.before(async () => {
  if (hasDisplay) await launchHarness();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, 'renderer threw: ' + pageExceptions.slice(0, 3).join('\n'));
});

test('Eval Harness renderer mounts real component, runs recorded suite and renders accessible report', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJsStrict('window.__mountEvalHarness("loaded")'), true);
  await waitFor('!!document.querySelector("main.eval-harness") && !document.querySelector(".eval-harness__loading")', 15_000, 'Eval Harness suite load');
  assert.equal(await evalJsStrict('document.querySelectorAll(".eval-harness__case").length'), 1);
  assert.equal(await evalJsStrict(bodyHas('Release regression')), true);
  assert.equal(await evalJsStrict('document.querySelector("#eval-harness-run-case-smoke")?.options.length'), 2, 'recorded run option is available');

  assert.equal(await evalJsStrict(`(() => {
    const select = document.querySelector("#eval-harness-run-case-smoke");
    if (!select) return false;
    select.value = "run-smoke-001";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`), true, 'assign recorded run to the case');
  assert.equal(await evalJsStrict(`(() => {
    const buttons = [...document.querySelectorAll(".eval-harness__actions button")];
    const run = buttons.at(-1);
    if (!run || run.disabled) return false;
    run.click();
    return true;
  })()`), true, 'run the deterministic recorded suite');
  await waitFor('!!document.querySelector(".eval-harness__report")', 10_000, 'report rendering');
  assert.equal(await evalJsStrict('document.querySelector("[role=progressbar]")?.getAttribute("aria-valuenow")'), '100');
  assert.equal(await evalJsStrict('document.querySelector(".eval-harness__report-stats")?.getAttribute("aria-label")?.length > 0'), true);
  assert.equal(await evalJsStrict(bodyHas('No recorded errors')), true);
  assert.equal(await evalJsStrict('document.querySelectorAll(".eval-harness__stat").length'), 4);
  assert.equal(await evalJsStrict('window.__evalHarnessReportCalls().length'), 1);
  assert.equal(await evalJsStrict('window.__evalHarnessReportCalls()[0]?.runsByCaseId?.["case-smoke"]'), 'run-smoke-001', 'the selected recorded run ID is sent to the deterministic scorer');
});

test('Eval Harness renderer has no horizontal overflow at desktop, tablet or phone widths', { skip: !hasDisplay }, async () => {
  await evalJsStrict('window.__mountEvalHarness("loaded")');
  await waitFor('!!document.querySelector("main.eval-harness") && !document.querySelector(".eval-harness__loading")', 15_000, 'Eval Harness suite load');
  for (const [width, height] of [[1280, 900], [800, 900], [390, 844]]) {
    const size = await setViewport(width, height);
    assert.equal(size.width, width, 'renderer viewport matches ' + width + 'px');
    assert.ok(size.scrollWidth <= width, 'Eval Harness must not overflow horizontally at ' + width + 'px (scrollWidth ' + size.scrollWidth + ')');
  }
});

test('Eval Harness renderer announces list failures and keeps the view mounted', { skip: !hasDisplay }, async () => {
  await evalJsStrict('window.__mountEvalHarness("load-fails")');
  await waitFor('!!document.querySelector(".eval-harness__message--error[role=alert]")', 10_000, 'load error alert');
  assert.equal(await evalJsStrict(bodyHas('evals list failed')), true);
  assert.equal(await evalJsStrict('!!document.querySelector("main.eval-harness")'), true);
});
