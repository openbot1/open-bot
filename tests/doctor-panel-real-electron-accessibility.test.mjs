import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { signalAppProcessTree, waitForExit, waitForProcessGroupExit } from './process-tree.mjs';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const hasDisplay = Boolean(process.env.DISPLAY);
const expectedHead = process.env.DOCTOR_PANEL_EXPECTED_HEAD_SHA ?? '';
const evidenceEnabled = process.env.UI_VISUAL_EVIDENCE === '1';
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-doctor-evidence-'));
const profileDir = path.join(tempRoot, 'profile');
const bundlePath = path.join(tempRoot, 'bundle.js');
const artifactDir = path.join(REPO, 'artifacts', 'ui-acceptance', 'doctor-panel');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let child = null;
let ws = null;
let nextId = 0;
const pending = new Map();
const pageExceptions = [];
const states = [];
let cdpPort = null;

function cdpCall(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await cdpCall('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text ?? 'Renderer evaluation failed');
  return result.result?.value;
}
async function waitFor(expression, label, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try { last = await evaluate(expression); if (last) return last; } catch {}
    await sleep(150);
  }
  throw new Error('Timed out waiting for ' + label + '; last=' + String(last));
}
async function axSnapshot() {
  const tree = await cdpCall('Accessibility.getFullAXTree');
  const nodes = tree.nodes ?? [];
  const statuses = nodes.filter((node) => node.role?.value === 'status');
  assert.equal(statuses.length, 1, 'DoctorPanel exposes exactly one persistent status region');
  const property = (name) => statuses[0].properties?.find((item) => item.name === name)?.value?.value;
  const live = property('live');
  const atomic = property('atomic');
  assert.equal(live, 'polite', 'DoctorPanel status region announces politely in the AX tree');
  assert.equal(atomic, true, 'DoctorPanel status region is atomic in the AX tree');
  return {
    statusRoleCount: statuses.length,
    statusName: statuses[0].name?.value ?? '',
    statusLive: live,
    statusAtomic: atomic,
    alertRoleCount: nodes.filter((node) => node.role?.value === 'alert').length,
  };
}
async function capture(name, viewport) {
  const ax = await axSnapshot();
  if (!evidenceEnabled) {
    states.push({ name, viewport, ax });
    return;
  }
  const shot = await cdpCall('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  assert.ok(shot.data, 'Chromium returned screenshot bytes');
  fs.mkdirSync(artifactDir, { recursive: true });
  fs.writeFileSync(path.join(artifactDir, name + '.png'), Buffer.from(shot.data, 'base64'));
  states.push({ name, viewport, ax, capturedAt: new Date().toISOString() });
}
async function connectElectron() {
  const deadline = Date.now() + 60000;
  let pageUrl = null;
  while (Date.now() < deadline) {
    try {
      const portFile = path.join(profileDir, 'DevToolsActivePort');
      if (fs.existsSync(portFile)) {
        cdpPort = Number(fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0]);
        const targets = await (await fetch('http://127.0.0.1:' + cdpPort + '/json/list')).json();
        const page = targets.find((item) => item.type === 'page' && item.url.includes('doctor-evidence.html'));
        if (page) { pageUrl = page.webSocketDebuggerUrl; break; }
      }
    } catch {}
    await sleep(200);
  }
  assert.ok(pageUrl, 'real Electron DoctorPanel fixture page did not appear');
  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('Electron CDP websocket failed')), { once: true });
  });
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1200));
      return;
    }
    if (message.id && pending.has(message.id)) {
      const entry = pending.get(message.id);
      pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.error) entry.reject(new Error(message.error.message));
      else entry.resolve(message.result ?? {});
    }
  });
  await cdpCall('Runtime.enable');
  await cdpCall('Page.enable');
  await cdpCall('Accessibility.enable');
  await waitFor('document.querySelector("[data-testid=doctor-panel]") !== null', 'production DoctorPanel mount');
}
async function launchElectron() {
  assert.ok(fs.existsSync(ELECTRON), 'Electron binary is installed');
  fs.mkdirSync(profileDir, { recursive: true });
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'doctor-panel-accessibility-harness.tsx')],
    bundle: true, format: 'iife', platform: 'browser', target: 'chrome130', jsx: 'automatic',
    outfile: bundlePath, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning',
  });
  const css = fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
  fs.writeFileSync(path.join(tempRoot, 'package.json'), JSON.stringify({ name: 'doctor-panel-evidence', private: true, version: '0.0.0', main: 'main.js' }));
  fs.writeFileSync(path.join(tempRoot, 'main.js'), `const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 1440, height: 900, webPreferences: { contextIsolation: true, nodeIntegration: false } });
  win.loadFile(path.join(__dirname, 'doctor-evidence.html'));
});`);
  fs.writeFileSync(path.join(tempRoot, 'doctor-evidence.html'), '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>DoctorPanel accessibility evidence</title><style>html,body,#root{width:100%;min-height:100%;margin:0}body{overflow-x:hidden}</style><style>' + css + '</style></head><body><div id="root"></div><script src="./bundle.js"></script></body></html>');
  child = spawn(ELECTRON, [tempRoot, '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--remote-debugging-port=0', '--user-data-dir=' + profileDir], {
    cwd: tempRoot, detached: process.platform !== 'win32',
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' }, stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });
  child.once('error', (error) => { stderr += error.message; });
  await connectElectron();
}
async function clickRun() {
  await evaluate('document.querySelector("[data-testid=doctor-run]").click()');
}
async function setMode(mode) { await evaluate('window.__setDoctorMode(' + JSON.stringify(mode) + ')'); }
async function stopElectron() {
  if (ws) { try { ws.close(); } catch {} ws = null; }
  for (const [id, item] of pending) { clearTimeout(item.timer); item.reject(new Error('Electron closed')); pending.delete(id); }
  if (!child) return;
  const proc = child; child = null; const pid = proc.pid;
  signalAppProcessTree(proc, 'SIGTERM');
  const [leader, group] = await Promise.all([waitForExit(proc, 5000), waitForProcessGroupExit(pid, 5000)]);
  if (!leader || !group) {
    signalAppProcessTree(proc, 'SIGKILL');
    const [killed, groupKilled] = await Promise.all([waitForExit(proc, 5000), waitForProcessGroupExit(pid, 5000)]);
    if (!killed || !groupKilled) throw new Error('Electron process tree did not exit');
  }
}

test.before(async () => { if (hasDisplay) await launchElectron(); });
test.after(async () => {
  let cleanupError = null;
  try { await stopElectron(); } catch (error) { cleanupError = error; }
  fs.rmSync(tempRoot, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, 'Electron renderer exceptions: ' + pageExceptions.slice(0, 5).join('\n'));
  if (cleanupError) throw cleanupError;
});

test('real Electron DoctorPanel exposes idle, running, result and error states to screenshots and Chromium AX', { skip: !hasDisplay }, async () => {
  if (evidenceEnabled) {
    assert.match(expectedHead, /^[0-9a-f]{40}$/, 'evidence must pin the exact pull request head');
  } else if (expectedHead) {
    assert.match(expectedHead, /^[0-9a-f]{40}$/, 'optional exact-head pin must be a full SHA');
  }
  await waitFor('document.querySelector("[data-testid=doctor-live-status]") !== null', 'persistent status region');
  const idle = await axSnapshot();
  assert.equal(await evaluate('document.querySelector("[data-testid=doctor-run]").disabled'), false);
  await capture('doctor-idle-desktop-1440x900', '1440x900');

  await setMode('pending');
  await clickRun();
  await waitFor('document.querySelector("[data-testid=doctor-run]").disabled && document.querySelector("[data-testid=doctor-live-status]").textContent.trim().length > 0', 'running state announcement');
  const running = await axSnapshot();
  assert.equal(running.alertRoleCount, 0);
  await capture('doctor-running-desktop-1440x900', '1440x900');

  await evaluate('window.__resolveDoctor()');
  await waitFor('document.querySelector("[data-testid=doctor-verdict]") !== null && document.querySelector("[data-testid=doctor-live-status]").textContent.trim().length > 0', 'successful result announcement');
  const success = await axSnapshot();
  assert.equal(success.alertRoleCount, 0);
  await capture('doctor-success-desktop-1440x900', '1440x900');

  await setMode('report-fail');
  await clickRun();
  await waitFor('document.querySelector("[data-testid=doctor-verdict]")?.textContent.trim().length > 0', 'failed check report');
  const failedReport = await axSnapshot();
  assert.equal(failedReport.alertRoleCount, 0);
  await capture('doctor-failed-report-desktop-1440x900', '1440x900');

  await setMode('reject');
  await clickRun();
  await waitFor('document.querySelector("[data-testid=doctor-error]") !== null', 'localized IPC failure alert');
  const rejected = await axSnapshot();
  assert.equal(rejected.alertRoleCount, 1, 'an IPC rejection is exposed exactly once as an alert');
  assert.equal(await evaluate('document.body.textContent.includes("DOCTOR_FIXTURE_SECRET_SHOULD_NOT_RENDER")'), false, 'raw exception text is never rendered');
  await capture('doctor-ipc-error-desktop-1440x900', '1440x900');

  await setMode('missing');
  await clickRun();
  await waitFor('document.querySelector("[data-testid=doctor-error]") !== null', 'missing IPC handler alert');
  const missing = await axSnapshot();
  assert.equal(missing.alertRoleCount, 1, 'a missing IPC handler is exposed exactly once as an alert');
  await capture('doctor-missing-handler-desktop-1440x900', '1440x900');

  await cdpCall('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
  await capture('doctor-missing-handler-phone-390x844', '390x844');

  // The full-suite run also exercises a pending request completing after unmount.
  await setMode('pending');
  await clickRun();
  await waitFor('document.querySelector("[data-testid=doctor-run]").disabled', 'pending request before unmount');
  await evaluate('window.__unmountDoctor()');
  await evaluate('window.__resolveDoctor()');
  await sleep(200);
  assert.equal(pageExceptions.length, 0, 'late DoctorPanel completion after unmount does not throw');

  if (evidenceEnabled) {
    const manifest = {
      headSha: expectedHead,
      runtime: 'real Electron / Chromium DevTools Protocol',
      workflowRunId: process.env.GITHUB_RUN_ID ?? null,
      workflowAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
      workflowCommit: process.env.GITHUB_SHA ?? null,
      viewports: ['1440x900', '390x844'],
      states: [
        { name: 'idle', ax: idle },
        { name: 'running', ax: running },
        { name: 'success', ax: success },
        { name: 'failed-report', ax: failedReport },
        { name: 'ipc-rejection', ax: rejected },
        { name: 'missing-handler', ax: missing },
      ],
      screenshots: fs.readdirSync(artifactDir).filter((name) => name.endsWith('.png')),
    };
    fs.writeFileSync(path.join(artifactDir, 'doctor-panel-accessibility-evidence.json'), JSON.stringify(manifest, null, 2));
    assert.equal(manifest.screenshots.length, 7, 'desktop state screenshots and phone screenshot are all captured');
  }
});
