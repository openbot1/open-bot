/**
 * Chromium renderer regression for the Windows forced-colors stylesheet.
 *
 * Runs a real Electron/Chromium page under xvfb and uses CDP media emulation
 * to activate forced-colors. This verifies browser-applied computed styles;
 * it is not a substitute for physical Windows High Contrast Mode testing.
 *
 * Run: xvfb-run -a node --test tests/forced-colors-runtime-emulation.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const USER_DATA_DIR = path.join(tmpDir, 'user-data');
const hasDisplay = Boolean(process.env.DISPLAY);
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-forced-colors-'));
const pageExceptions = [];
const pending = new Map();

let child = null;
let ws = null;
let nextId = 1;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readDevToolsPort() {
  let contents;
  try {
    contents = fs.readFileSync(path.join(USER_DATA_DIR, 'DevToolsActivePort'), 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }

  const [portLine, webSocketPath] = contents.split(/\\r?\\n/);
  if (!portLine || !webSocketPath) return null;
  if (!/^\\d+$/.test(portLine)) {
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

function sendCdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      reject(new Error('CDP websocket is not open'));
      return;
    }

    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP ${method} timed out`));
    }, 10_000);

    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) {
        reject(new Error(message.error.message ?? JSON.stringify(message.error)));
        return;
      }
      resolve(message.result);
    });

    ws.send(JSON.stringify({ id, method, params }));
  });
}

function evalJs(expression) {
  return sendCdp('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  }).then((result) => {
    if (result.exceptionDetails) {
      throw new Error(`renderer evaluation threw: ${JSON.stringify(result.exceptionDetails).slice(0, 500)}`);
    }
    return result.result?.value;
  });
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let lastValue = null;
  while (Date.now() < deadline) {
    try {
      lastValue = await evalJs(expression);
      if (lastValue) return;
    } catch {
      // The document may still be navigating or attaching its stylesheet.
    }
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${label}; last value: ${JSON.stringify(lastValue)}`);
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;

  while (Date.now() < deadline) {
    try {
      const port = readDevToolsPort();
      if (port) {
        const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        const page = targets.find((target) => target.type === 'page' && target.url.endsWith('/index.html'));
        if (page) {
          pageUrl = page.webSocketDebuggerUrl;
          break;
        }
      }
    } catch {
      // Electron has not opened the DevTools endpoint yet.
    }
    await sleep(250);
  }

  assert.ok(pageUrl, `Electron page target did not appear within ${CDP_DEADLINE_MS / 1000}s`);

  await new Promise((resolve, reject) => {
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
        const settle = pending.get(message.id);
        pending.delete(message.id);
        settle(message);
      }
    };
  });

  await sendCdp('Runtime.enable');
  await waitFor(
    'document.readyState === "complete" && Array.from(document.styleSheets).some((sheet) => sheet.href?.endsWith("/forced-colors.css"))',
    10_000,
    'the renderer document and forced-colors stylesheet to finish loading',
  );
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-forced-colors-runtime-harness',
    private: true,
    version: '0.0.0',
    main: 'main.cjs',
  }), 'utf8');

  fs.writeFileSync(path.join(tmpDir, 'main.cjs'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 960,
    height: 720,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'index.html'));
});
`, 'utf8');

  fs.writeFileSync(path.join(tmpDir, 'index.html'), `<!doctype html>
<meta charset="utf-8">
<title>Open Bot forced-colors renderer test</title>
<link rel="stylesheet" href="./forced-colors.css">
<body>
  <main class="app">
    <aside class="sidebar" id="sidebar">
      <button class="btn" id="normalButton">Action</button>
      <button class="btn" id="disabledButton" disabled>Disabled</button>
      <div class="bot-item active" id="selectedBot">Selected bot</div>
      <span class="badge">Local</span>
      <a href="#details" id="link">Details</a>
      <input id="focusTarget" aria-label="Focus target">
    </aside>
    <section class="main">
      <header class="chat-header">Chat</header>
      <div class="msg user">User message</div>
      <div class="panel">Panel</div>
    </section>
  </main>
</body>`, 'utf8');

  fs.copyFileSync(
    path.join(REPO, 'apps/desktop/src/renderer/forced-colors.css'),
    path.join(tmpDir, 'forced-colors.css'),
  );

  fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  child = spawn(ELECTRON, [
    tmpDir,
    '--no-sandbox',
    '--remote-debugging-port=0',
    `--user-data-dir=${USER_DATA_DIR}`,
  ], {
    cwd: tmpDir,
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.stderr.on('data', () => {});
  await connectCdp();
}

async function quitApp() {
  if (ws) {
    try { ws.close(); } catch { /* already closed */ }
    ws = null;
  }
  pending.clear();

  if (!child) return;
  const proc = child;
  child = null;
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  proc.kill('SIGTERM');
  await Promise.race([exited, sleep(5000).then(() => proc.kill('SIGKILL'))]);
}

test.before(async () => {
  if (hasDisplay) await launchHarness();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\n')}`);
});

test('Chromium applies forced-colors palette, focus and selection cues', { skip: !hasDisplay }, async () => {
  await sendCdp('Emulation.setEmulatedMedia', {
    features: [{ name: 'forced-colors', value: 'active' }],
  });

  const state = await evalJs(`(() => {
    const style = (selector) => getComputedStyle(document.querySelector(selector));
    document.querySelector('#focusTarget').focus();
    const sidebar = style('#sidebar');
    const selected = style('#selectedBot');
    const link = style('#link');
    const disabled = style('#disabledButton');
    const input = style('#focusTarget');
    return {
      forcedColors: matchMedia('(forced-colors: active)').matches,
      sidebarBackground: sidebar.backgroundColor,
      sidebarColor: sidebar.color,
      selectedOutlineWidth: selected.outlineWidth,
      selectedOutlineStyle: selected.outlineStyle,
      linkDecoration: link.textDecorationLine,
      disabledColor: disabled.color,
      disabledBorderStyle: disabled.borderTopStyle,
      fieldBackground: input.backgroundColor,
      focusOutlineWidth: input.outlineWidth,
      focusOutlineStyle: input.outlineStyle,
    };
  })()`);

  assert.equal(state.forcedColors, true, 'CDP must activate the forced-colors media feature');
  assert.notEqual(state.sidebarBackground, 'rgba(0, 0, 0, 0)', 'main surfaces must not stay transparent');
  assert.notEqual(state.sidebarColor, 'rgba(0, 0, 0, 0)', 'main text must use a system foreground');
  assert.equal(state.selectedOutlineWidth, '2px', 'selected bot state must have a non-color outline');
  assert.equal(state.selectedOutlineStyle, 'solid');
  assert.ok(state.linkDecoration.includes('underline'), 'links must retain a non-color cue');
  assert.notEqual(state.disabledColor, '', 'disabled controls must retain a system-palette color');
  assert.notEqual(state.disabledBorderStyle, 'none', 'disabled controls must remain visibly bounded');
  assert.notEqual(state.fieldBackground, 'rgba(0, 0, 0, 0)', 'form fields must use a system surface');
  assert.equal(state.focusOutlineWidth, '2px', 'keyboard focus must remain visible');
  assert.equal(state.focusOutlineStyle, 'solid');
});
