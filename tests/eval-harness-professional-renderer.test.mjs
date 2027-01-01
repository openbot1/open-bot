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
  await cdp.cdpCall('Page.enable');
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

async function captureEvidence(filename, width, height) {
  const size = await setViewport(width, height);
  assert.equal(size.width, width, 'renderer viewport matches ' + width + 'px');
  assert.ok(size.scrollWidth <= width, 'Eval Harness does not overflow at ' + width + 'px');
  const screenshot = await cdp.cdpCall('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
  });
  assert.ok(screenshot.data, 'Chromium returns screenshot bytes for ' + filename);
  const directory = path.join(REPO, 'artifacts', 'ui-acceptance', 'eval-harness');
  fs.mkdirSync(directory, { recursive: true });
  const outputPath = path.join(directory, filename);
  fs.writeFileSync(outputPath, Buffer.from(screenshot.data, 'base64'));
  assert.ok(fs.statSync(outputPath).size > 0, 'visual evidence is non-empty: ' + filename);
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
  assert.equal(await evalJsStrict('!!document.querySelector(".eval-harness__live-status[role=status][aria-live=polite][aria-atomic=true]")'), true, 'persistent live region is mounted before result changes');
  await evalJsStrict('window.__evalHarnessLiveRegion = document.querySelector(".eval-harness__live-status"); true');
  assert.equal(await evalJsStrict('document.querySelectorAll(".eval-harness__case").length'), 1);
  assert.equal(await evalJsStrict(bodyHas('Release regression')), true);
  assert.equal(await evalJsStrict('document.querySelector("#eval-harness-run-case-smoke")?.options.length'), 2, 'recorded run option is available');
  await captureEvidence('eval-harness-suite-desktop-1280x900.png', 1280, 900);
  await captureEvidence('eval-harness-suite-phone-390x844.png', 390, 844);
  await setViewport(1280, 900);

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
  await waitFor('document.querySelector("main.eval-harness")?.getAttribute("aria-busy") === "false"', 10_000, 'Eval Harness report run to settle');
  assert.equal(await evalJsStrict('window.__evalHarnessLiveRegion === document.querySelector(".eval-harness__live-status")'), true, 'the live region node remains mounted when the report appears');
  assert.equal(await evalJsStrict('document.querySelector(".eval-harness__live-status")?.textContent?.trim() === document.querySelector(".eval-harness__report .eval-harness__section-heading > div > p:last-child")?.textContent?.trim()'), true, 'the persistent live region announces the settled report summary');
  assert.equal(await evalJsStrict('document.querySelector(".eval-harness__report")?.hasAttribute("aria-live")'), false, 'the conditional report is not itself the live region');
  assert.equal(await evalJsStrict('document.querySelector("[role=progressbar]")?.getAttribute("aria-valuenow")'), '100');
  assert.equal(await evalJsStrict('document.querySelector(".eval-harness__report-stats")?.getAttribute("aria-label")?.length > 0'), true);
  assert.equal(await evalJsStrict(bodyHas('No recorded errors')), true);
  assert.equal(await evalJsStrict('document.querySelectorAll(".eval-harness__stat").length'), 4);
  assert.equal(await evalJsStrict('window.__evalHarnessReportCalls().length'), 1);
  assert.equal(await evalJsStrict('window.__evalHarnessReportCalls()[0]?.runsByCaseId?.["case-smoke"]'), 'run-smoke-001', 'the selected recorded run ID is sent to the deterministic scorer');
  await captureEvidence('eval-harness-report-desktop-1280x900.png', 1280, 900);
  await captureEvidence('eval-harness-report-phone-390x844.png', 390, 844);
});

test('Eval Harness redacts suite/case names, recorded-run titles, report details, skipped data and errors', { skip: !hasDisplay }, async () => {
  await evalJsStrict('window.__mountEvalHarness("redaction")');
  await waitFor('!!document.querySelector("main.eval-harness") && !document.querySelector(".eval-harness__loading")', 15_000, 'redaction scenario load');
  const suiteOptionText = await evalJsStrict('document.querySelector("[data-testid=eval-harness-suite-select] option")?.textContent ?? ""');
  assert.ok(await evalJsStrict('!!document.querySelector("[data-testid=eval-harness-suite-select]")'), 'suite selector exists');
  assert.ok(suiteOptionText.trim().length > 0, 'suite option has visible text before secret checks');
  const caseHeadingText = await evalJsStrict('document.querySelector(".eval-harness__case h4")?.textContent ?? ""');
  assert.ok(await evalJsStrict('!!document.querySelector(".eval-harness__case h4")'), 'case heading exists');
  assert.ok(caseHeadingText.trim().length > 0, 'case heading has visible text before secret checks');
  assert.equal(suiteOptionText.includes('PRIVATE KEY'), false, 'private-key marker is not exposed in the suite option');
  assert.equal(suiteOptionText.includes('recorded-run-fixture-secret'), false, 'private-key body is not exposed in the suite option');
  assert.equal(caseHeadingText.includes('PRIVATE KEY'), false, 'private-key marker is not exposed in the case heading');
  assert.equal(caseHeadingText.includes('recorded-run-fixture-secret'), false, 'private-key body is not exposed in the case heading');

  const pickerText = await evalJsStrict('document.querySelector("#eval-harness-run-case-smoke")?.textContent ?? ""');
  assert.ok(pickerText.trim().length > 0);
  assert.equal(pickerText.includes('PRIVATE KEY'), false, 'private-key marker is not exposed in the picker');
  assert.equal(pickerText.includes('recorded-run-fixture-secret'), false, 'private-key body is not exposed in the picker');

  assert.equal(await evalJsStrict(`(() => {
    const select = document.querySelector("#eval-harness-run-case-smoke");
    if (!select) return false;
    select.value = "run-smoke-001";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`), true, 'assign the recorded run');
  assert.equal(await evalJsStrict(`(() => {
    const run = [...document.querySelectorAll(".eval-harness__actions button")].at(-1);
    if (!run || run.disabled) return false;
    run.click();
    return true;
  })()`), true, 'run the recorded suite');
  await waitFor('!!document.querySelector(".eval-harness__report")', 10_000, 'redacted report rendering');
  assert.ok(await evalJsStrict('!!document.querySelector(".eval-harness__report")'), 'report exists after a recorded suite run');
  const reportText = await evalJsStrict('document.querySelector(".eval-harness__report")?.textContent ?? ""');
  assert.ok(reportText.trim().length > 0, 'report has visible text before secret checks');
  assert.equal(reportText.includes('PRIVATE KEY'), false, 'private-key marker is not exposed in report');
  assert.equal(reportText.includes('recorded-run-fixture-secret'), false, 'private-key body is not exposed in report');

  await evalJsStrict('window.__mountEvalHarness("load-fails-secret")');
  await waitFor('!!document.querySelector(".eval-harness p.error[role=alert]") && document.querySelector(".eval-harness p.error[role=alert]").textContent.trim().length > 0', 10_000, 'non-empty redacted load error');
  assert.ok(await evalJsStrict('!!document.querySelector(".eval-harness p.error[role=alert]")'), 'persistent error alert exists');
  const errorText = await evalJsStrict('document.querySelector(".eval-harness p.error[role=alert]")?.textContent ?? ""');
  assert.ok(errorText.trim().length > 0, 'error alert contains non-empty redacted feedback');
  assert.equal(errorText.includes('PRIVATE KEY'), false, 'private-key marker is not exposed in errors');
  assert.equal(errorText.includes('recorded-run-fixture-secret'), false, 'private-key body is not exposed in errors');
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
  await waitFor('!!document.querySelector(".eval-harness p.error[role=alert]")', 10_000, 'load error alert');
  assert.equal(await evalJsStrict(bodyHas('evals list failed')), true);
  assert.equal(await evalJsStrict('!!document.querySelector("main.eval-harness")'), true);
});
