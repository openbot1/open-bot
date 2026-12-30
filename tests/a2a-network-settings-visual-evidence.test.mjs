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
const FIXTURE = path.join(REPO, 'tests', 'fixtures', 'a2a-network-settings-visual-harness.tsx');
const OUTPUT = path.join(REPO, 'artifacts', 'ui-acceptance', 'a2a-network-settings');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-a2a-visual-'));
const profile = path.join(tmp, 'profile');
fs.mkdirSync(profile, { recursive: true });

let child;
let ws;
let port;
let nextId = 1;
const pending = new Map();
const exceptions = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result ?? {});
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
function evaluate(expression) {
  return cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }).then((r) => {
    if (r.exceptionDetails) throw new Error('renderer evaluate exception: ' + JSON.stringify(r.exceptionDetails));
    return r.result?.value;
  });
}
async function waitFor(expression, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    try { if (await evaluate(expression)) return; } catch {}
    await sleep(200);
  }
  throw new Error('Timed out waiting for ' + label);
}
async function connect() {
  const until = Date.now() + CDP_DEADLINE_MS;
  let target;
  while (Date.now() < until) {
    const currentPort = port ?? readDevToolsPort(profile);
    if (currentPort) {
      port = currentPort;
      try {
        const response = await fetch('http://127.0.0.1:' + port + '/json/list');
        const targets = await response.json();
        target = targets.find((item) => item.type === 'page' && item.url.includes('harness.html'));
        if (target) break;
      } catch {}
    }
    await sleep(250);
  }
  assert.ok(target, 'Electron harness page exposed a DevTools target');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP websocket failed'));
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params?.exceptionDetails?.text ?? 'renderer exception');
      if (message.id && pending.has(message.id)) {
        pending.get(message.id)(message);
        pending.delete(message.id);
      }
    };
  });
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await waitFor('typeof window.__mountA2aNetworkSettings === "function"', 'production component mount');
  assert.equal(await evaluate('window.__mountA2aNetworkSettings()'), true);
  await waitFor('document.querySelector("[role=status]") && !document.querySelector("[role=status]").textContent.trim() && document.querySelector("button.btn") && !document.querySelector("button.btn").disabled && !document.querySelector(".card")?.getAttribute("aria-busy")?.includes("true")', 'policy load complete and empty live region');
}
async function capture(filename) {
  const result = await cdp('Page.captureScreenshot', { format: 'png', fromSurface: true });
  fs.mkdirSync(OUTPUT, { recursive: true });
  fs.writeFileSync(path.join(OUTPUT, filename), Buffer.from(result.data, 'base64'));
  assert.ok(fs.statSync(path.join(OUTPUT, filename)).size > 1000, filename + ' is a real non-empty PNG capture');
}
async function stop() {
  if (ws) { try { ws.close(); } catch {} ws = null; }
  pending.clear();
  if (child && child.exitCode === null) {
    child.kill('SIGTERM');
    await new Promise((resolve) => {
      const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} resolve(); }, 4000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
    });
  }
}
test.after(async () => {
  await stop();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('real Electron captures empty and saved A2A network settings states', async () => {
  fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'a2a-visual-harness', version: '1.0.0', main: 'main.js' }));
  fs.writeFileSync(path.join(tmp, 'main.js'), [
    "const { app, BrowserWindow } = require('electron');",
    "const path = require('node:path');",
    "app.whenReady().then(() => { const win = new BrowserWindow({ width: 1440, height: 900, webPreferences: { contextIsolation: true, nodeIntegration: false } }); win.loadFile(path.join(__dirname, 'harness.html')); });",
  ].join('\n'));
  fs.writeFileSync(path.join(tmp, 'harness.html'), '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>A2A settings evidence</title><link rel="stylesheet" href="./bundle.css"><div id="root"></div><script src="./bundle.js"></script>');
  await build({ entryPoints: [FIXTURE], bundle: true, format: 'iife', platform: 'browser', jsx: 'automatic', outfile: path.join(tmp, 'bundle.js'), define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  assert.ok(fs.existsSync(path.join(tmp, 'bundle.css')), 'production renderer CSS bundled');
  child = spawn(ELECTRON, [tmp, '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + profile], { cwd: tmp, stdio: 'ignore' });
  await connect();

  const empty = await evaluate('(() => { const node = document.querySelector("[role=status]"); const style = node && getComputedStyle(node); const card = document.querySelector(".card"); return { title: document.querySelector("h3")?.textContent.trim(), statusClass: node?.className, statusText: node?.textContent.trim(), width: style?.width, height: style?.height, border: style?.borderWidth, card: !!card, saveDisabled: document.querySelector("button.btn")?.disabled }; })()');
  assert.ok(empty.title, 'production A2A settings title rendered');
  assert.equal(empty.statusClass, 'chat-copy-announcement');
  assert.equal(empty.statusText, '');
  assert.equal(empty.width, '1px');
  assert.equal(empty.height, '1px');
  assert.equal(empty.border, '0px');
  assert.equal(empty.card, true);
  assert.equal(empty.saveDisabled, false);
  await capture('a2a-network-settings-empty-1440x900.png');

  assert.equal(await evaluate('(() => { const button = document.querySelector("button.btn"); if (!button || button.disabled) return false; button.click(); return true; })()'), true, 'save clicked through the rendered UI');
  await waitFor('document.querySelector("[role=status]")?.classList.contains("notice") && !!document.querySelector("[role=status]").textContent.trim()', 'saved success notice');
  const saved = await evaluate('(() => ({ statusClass: document.querySelector("[role=status]")?.className, statusText: document.querySelector("[role=status]")?.textContent.trim(), saveLabel: document.querySelector("button.btn")?.textContent.trim() }))()');
  assert.equal(saved.statusClass, 'notice ok');
  assert.ok(saved.statusText, 'successful save has visible localized feedback');
  await capture('a2a-network-settings-saved-1440x900.png');

  const manifest = {
    revision: process.env.A2A_EVIDENCE_HEAD_SHA ?? null,
    runtime: 'real Electron / Chromium DevTools Protocol',
    component: 'production A2aNetworkSettings.tsx and production renderer styles.css',
    bridge: 'deterministic test-only preload bridge; get policy returns loopback-only and save resolves successfully',
    viewport: '1440x900',
    empty,
    saved,
    screenshots: ['a2a-network-settings-empty-1440x900.png', 'a2a-network-settings-saved-1440x900.png'],
  };
  fs.writeFileSync(path.join(OUTPUT, 'a2a-network-settings-evidence.json'), JSON.stringify(manifest, null, 2) + '\n');
  assert.equal(exceptions.length, 0, 'no renderer exceptions: ' + exceptions.join('; '));
});
