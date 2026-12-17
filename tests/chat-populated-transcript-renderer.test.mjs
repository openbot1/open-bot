/**
 * Real Electron/Chromium acceptance for a populated Chat Workspace.
 * All transcript and IPC data is synthetic. Covers Markdown, code,
 * tool-output redaction, and narrow viewport geometry missing from
 * the empty-state-only UI smoke.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
const FIXTURE = path.join(REPO, 'tests', 'fixtures', 'chat-populated-transcript-harness.tsx');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-populated-chat-'));
const userDataDir = path.join(tmpDir, 'profile');
const bundlePath = path.join(tmpDir, 'bundle.js');
const artifactDir = path.join(REPO, 'artifacts', 'ui-acceptance');
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pending = new Map();
const exceptions = [];
const captures = [];
let child = null, ws = null, nextId = 1, port = null;

function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15_000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(message.error.message ?? JSON.stringify(message.error)));
      resolve(message.result);
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result?.exceptionDetails) throw new Error('Renderer exception: ' + JSON.stringify(result.exceptionDetails).slice(0, 700));
  return result?.result?.value;
}
function attach(url) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(url);
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP websocket failed'));
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') {
        exceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1000));
      } else if (message.id && pending.has(message.id)) {
        const finish = pending.get(message.id); pending.delete(message.id); finish(message);
      }
    };
  });
}
async function waitFor(expression, timeout, label) {
  const end = Date.now() + timeout; let last = null;
  while (Date.now() < end) {
    try { last = await evaluate(expression); if (last) return last; } catch { /* renderer still mounting */ }
    await sleep(250);
  }
  throw new Error('Timed out waiting for ' + label + '; last=' + JSON.stringify(last));
}
async function connect() {
  const end = Date.now() + CDP_DEADLINE_MS; let url = null, lastError = null;
  while (Date.now() < end) {
    try {
      if (port === null) port = await readDevToolsPort(userDataDir);
      if (port === null) lastError = 'DevToolsActivePort not published';
      else {
        const response = await fetch('http://127.0.0.1:' + port + '/json/list');
        if (!response.ok) lastError = 'HTTP ' + response.status;
        else {
          const target = (await response.json()).find((item) => item.type === 'page' && item.url.includes('harness.html'));
          if (target) { url = target.webSocketDebuggerUrl; break; }
        }
      }
    } catch (error) { lastError = error.name + ': ' + error.message; }
    await sleep(400);
  }
  assert.ok(url, 'Electron harness did not start; last error=' + (lastError ?? 'none'));
  await attach(url);
  await cdp('Runtime.enable');
  await waitFor("typeof window.__mountPopulatedChat === 'function'", 20_000, 'ChatView mount function');
}
async function launch() {
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'chat-populated-harness', private: true, version: '0.0.0', main: 'main.js' }));
  fs.writeFileSync(path.join(tmpDir, 'main.js'), [
    "const { app, BrowserWindow } = require('electron'); const path = require('node:path');",
    "app.whenReady().then(() => { const win = new BrowserWindow({ width: 1280, height: 800, webPreferences: { contextIsolation: true, nodeIntegration: false } }); win.loadFile(path.join(__dirname, 'harness.html')); });",
  ].join('\n'));
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), [
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Populated Chat Workspace</title><link rel="stylesheet" href="./styles.css">',
    '<div id="root"></div><script src="./bundle.js"></script>',
  ].join('\n'));
  fs.copyFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), path.join(tmpDir, 'styles.css'));
  await build({
    entryPoints: [FIXTURE], bundle: true, format: 'iife', platform: 'browser', jsx: 'automatic',
    outfile: bundlePath, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning',
    plugins: [{
      name: 'markdown-parser-and-worklet-url',
      setup(api) {
        api.onResolve({ filter: /^\.\/markdown$/ }, (args) => args.importer.endsWith('Markdown.tsx')
          ? { path: path.join(REPO, 'apps/desktop/src/renderer/components/markdown.ts') } : undefined);
        api.onResolve({ filter: /\?url$/ }, () => ({ path: 'worklet-url-stub', namespace: 'chat-worklet-stub' }));
        api.onLoad({ filter: /.*/, namespace: 'chat-worklet-stub' }, () => ({ contents: 'module.exports = "worklet-stub.js";', loader: 'js' }));
      },
    }],
  });
  child = spawn(ELECTRON, [tmpDir, '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + userDataDir], {
    cwd: tmpDir, env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => undefined);
  await connect();
}
async function quit() {
  if (ws) { try { ws.close(); } catch { /* socket already closed */ } ws = null; }
  pending.clear();
  if (!child) return;
  const processHandle = child; child = null;
  const exited = new Promise((resolve) => processHandle.once('exit', resolve));
  processHandle.kill('SIGTERM');
  await Promise.race([exited, sleep(5_000).then(() => processHandle.kill('SIGKILL'))]);
}
async function screenshot(name, viewport) {
  const result = await cdp('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: true });
  assert.ok(typeof result?.data === 'string' && result.data.length > 0, 'screenshot data missing');
  const png = Buffer.from(result.data, 'base64');
  fs.mkdirSync(artifactDir, { recursive: true });
  fs.writeFileSync(path.join(artifactDir, name + '.png'), png);
  captures.push({ filename: name + '.png', bytes: png.length, sha256: createHash('sha256').update(png).digest('hex'), viewport });
}

test.before(async () => { if (hasDisplay) await launch(); });
test.after(async () => {
  await quit();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(exceptions.length, 0, 'uncaught renderer exceptions: ' + exceptions.slice(0, 4).join(' | '));
  if (captures.length) fs.writeFileSync(path.join(artifactDir, 'chat-populated-transcript-manifest.json'), JSON.stringify({
    fixture: 'synthetic-only', commit: process.env.GITHUB_SHA ?? null,
    runId: process.env.GITHUB_RUN_ID ?? null, captures,
  }, null, 2));
});

test('real Electron renderer: populated Markdown transcript, tool redaction and responsive layout', { skip: !hasDisplay }, async () => {
  assert.equal(await evaluate('window.__mountPopulatedChat()'), true);
  await waitFor("document.querySelectorAll('.msg').length === 2 && document.querySelectorAll('.tool-card').length === 2", 15_000, 'two messages and two tool cards');
  await evaluate("document.querySelector('.tool-card').open = true; true");
  await waitFor("document.querySelector('.tool-card')?.open === true", 3_000, 'completed tool result expanded');
  const desktopExpression = "JSON.stringify((() => { const body=document.querySelector('[data-testid=chat-history-region]'); const user=document.querySelector('.msg.user'); const assistant=document.querySelector('.msg.assistant'); const cards=[...document.querySelectorAll('.tool-card')]; return { viewport:innerWidth, scrollWidth:document.documentElement.scrollWidth, userText:user?.textContent??'', userStrong:!!user?.querySelector('strong'), heading:!!assistant?.querySelector('h4.md-h2'), list:!!assistant?.querySelector('ul.md-list'), code:!!assistant?.querySelector('.md-code pre code'), codeScrollRegion:!!assistant?.querySelector('[data-testid=code-block-scroll-region]'), table:!!assistant?.querySelector('table.md-table'), link:!!assistant?.querySelector('a[href^=\"https://\"]'), copyMessage:!!assistant?.querySelector('[data-testid=copy-message-acceptance-assistant]'), copyCode:!!assistant?.querySelector('[data-testid=copy-code-button]'), tools:cards.map((card)=>card.querySelector('summary')?.textContent??''), toolResult:document.querySelector('.tool-card .result')?.textContent??'', redacted:document.body.textContent.includes('<redacted>'), leaks:document.body.textContent.includes('OPEN_BOT_SYNTHETIC'), bodyWidth:body?.getBoundingClientRect().width??0, assistantWidth:assistant?.getBoundingClientRect().width??0, toolWidth:cards[0]?.getBoundingClientRect().width??0 }; })())";
  const desktop = JSON.parse(await evaluate(desktopExpression));
  assert.equal(desktop.userStrong, false, 'user Markdown remains literal');
  assert.ok(desktop.userText.includes('**src/main.ts**'));
  for (const field of ['heading', 'list', 'code', 'codeScrollRegion', 'table', 'link', 'copyMessage', 'copyCode', 'redacted']) assert.equal(desktop[field], true, field + ' is present');
  assert.equal(desktop.tools.length, 2);
  assert.ok(desktop.toolResult.includes('Two relevant sections inspected.'), 'completed tool result is visible in screenshot');
  assert.ok(desktop.toolResult.includes('<redacted>'), 'credential redaction remains visible in tool output');
  assert.ok(desktop.tools.some((label) => label.includes('read_file')));
  assert.ok(desktop.tools.some((label) => label.includes('search_files')));
  assert.equal(desktop.leaks, false, 'credential canaries must not be rendered');
  assert.ok(desktop.bodyWidth > 0 && desktop.assistantWidth > 0 && desktop.toolWidth > 0);
  assert.ok(desktop.assistantWidth <= desktop.bodyWidth + 2);
  assert.ok(desktop.toolWidth <= desktop.bodyWidth + 2);
  assert.ok(desktop.scrollWidth <= desktop.viewport + 1, 'desktop has no document horizontal overflow');
  await screenshot('chat-populated-transcript-desktop', { width: desktop.viewport, height: 800 });

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await waitFor('innerWidth === 390', 5_000, '390px mobile viewport');
  const mobile = JSON.parse(await evaluate("JSON.stringify({ viewport:innerWidth, scrollWidth:document.documentElement.scrollWidth, assistantWidth:document.querySelector('.msg.assistant')?.getBoundingClientRect().width??0, toolWidth:document.querySelector('.tool-card')?.getBoundingClientRect().width??0 })"));
  assert.equal(mobile.viewport, 390);
  assert.ok(mobile.scrollWidth <= 391, 'mobile has no document horizontal overflow');
  assert.ok(mobile.assistantWidth <= 391, 'assistant surface fits mobile width');
  assert.ok(mobile.toolWidth <= 391, 'tool surface fits mobile width');
  const keyboardRegion = JSON.parse(await evaluate("JSON.stringify((() => { const region=document.querySelector('[data-testid=code-block-scroll-region]'); region?.focus(); return { active:document.activeElement===region, tabIndex:region?.tabIndex??-1, role:region?.getAttribute('role')??'', overflows:(region?.scrollWidth??0)>(region?.clientWidth??0) }; })())"));
  assert.equal(keyboardRegion.active, true, 'code scroll region can receive keyboard focus');
  assert.equal(keyboardRegion.tabIndex, 0);
  assert.equal(keyboardRegion.role, 'region');
  assert.equal(keyboardRegion.overflows, true, 'long code remains horizontally scrollable on mobile');
  await screenshot('chat-populated-transcript-mobile', { width: 390, height: 844 });
});
