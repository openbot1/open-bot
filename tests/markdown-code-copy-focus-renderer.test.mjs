/**
 * Real Electron/Chromium renderer smoke for Markdown code-copy focus.
 *
 * Exercises the actual Markdown component and its Clipboard API fallback.
 * Run: xvfb-run -a node --test tests/markdown-code-copy-focus-renderer.test.mjs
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

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const CDP_PORT = 10000 + (process.pid % 10000);
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let tmpDir = null;
let bundlePath = null;

let child = null;
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];

function cdpCall(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP ${method} timed out`));
    }, 15_000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(message.error.message ?? JSON.stringify(message.error)));
      resolve(message.result);
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJs(expression) {
  const response = await cdpCall('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (response?.exceptionDetails) {
    throw new Error(`Renderer evaluation failed: ${JSON.stringify(response.exceptionDetails).slice(0, 800)}`);
  }
  return response?.result?.value;
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  while (Date.now() < deadline) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      const page = targets.find((target) => target.type === 'page' && target.url.includes('harness.html'));
      if (page) {
        pageUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // Chromium's debugging endpoint is not ready yet.
    }
    await sleep(300);
  }
  assert.ok(pageUrl, 'Electron harness page did not appear in CDP');
  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => {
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
  await cdpCall('Runtime.enable');
  await evalJs('window.__mountMarkdown()');
  const mounted = Date.now() + 15_000;
  while (Date.now() < mounted) {
    if (await evalJs('!!document.querySelector("button[data-testid=md-code-copy]")')) return;
    await sleep(200);
  }
  throw new Error('Markdown Copy button did not mount');
}

async function launchHarness() {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-markdown-copy-focus-'));
  bundlePath = path.join(tmpDir, 'bundle.js');
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-markdown-copy-focus-harness',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 800,
    height: 600,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'harness.html'));
});
`, 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), `<!doctype html>
<meta charset="utf-8">
<title>Markdown copy focus harness</title>
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');
  await build({
    entryPoints: [path.join(REPO, 'tests/fixtures/markdown-code-copy-focus-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  child = spawn(ELECTRON, [tmpDir, '--no-sandbox', `--remote-debugging-port=${CDP_PORT}`], {
    cwd: tmpDir,
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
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
  const proc = child;
  child = null;
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  proc.kill('SIGTERM');
  await Promise.race([exited, sleep(5000).then(() => proc.kill('SIGKILL'))]);
}

async function waitForCopyResult(expectedStatus, { fallback }) {
  const deadline = Date.now() + 5000;
  let state = { status: '', execObserved: null, clipboardValue: null };
  while (Date.now() < deadline) {
    state = await evalJs(`(() => ({
      status: document.querySelector(".md-code-copy-status")?.textContent ?? "",
      execObserved: window.__execObserved ?? null,
      clipboardValue: window.__clipboardValue ?? null,
    }))()`);
    const operationCompleted = fallback
      ? state.execObserved !== null
      : state.clipboardValue !== null;
    if (state.status === expectedStatus && operationCompleted) return;
    await sleep(100);
  }
  throw new Error(
    `copy operation did not reach ${JSON.stringify(expectedStatus)}; last state: ${JSON.stringify(state)}`,
  );
}

async function clickCopy({ rejectClipboard, execResult, execThrows = false }) {
  return evalJs(`(() => {
    window.__rejectClipboard = ${JSON.stringify(rejectClipboard)};
    window.__execResult = ${JSON.stringify(execResult)};
    window.__execThrows = ${JSON.stringify(execThrows)};
    window.__execObserved = null;
    window.__clipboardValue = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value) => {
          window.__clipboardValue = value;
          if (window.__rejectClipboard) throw new Error('clipboard denied for test');
        },
      },
    });
    document.execCommand = (command) => {
      window.__execObserved = {
        command,
        activeTag: document.activeElement?.tagName ?? null,
        activeValue: document.activeElement?.value ?? null,
      };
      if (window.__execThrows) throw new Error('execCommand failed for test');
      return window.__execResult;
    };
    const button = document.querySelector('button[data-testid="md-code-copy"]');
    if (!button) return false;
    button.focus();
    button.click();
    return true;
  })()`);
}
async function copySnapshot() {
  return evalJs(`(() => {
    const button = document.querySelector('button[data-testid="md-code-copy"]');
    return {
      activeIsCopyButton: document.activeElement === button,
      activeTag: document.activeElement?.tagName ?? null,
      status: document.querySelector('.md-code-copy-status')?.textContent ?? '',
      textareaCount: document.querySelectorAll('textarea').length,
      renderedSource: document.querySelector('.md-code pre code')?.textContent ?? null,
      clipboardValue: window.__clipboardValue ?? null,
      execObserved: window.__execObserved,
    };
  })()`);
}

test('Markdown copy keeps keyboard focus for Clipboard API and fallback success/failure', { skip: !hasDisplay }, async () => {
  try {
    await launchHarness();

    // Async Clipboard API success should not create a fallback textarea.
    assert.equal(await clickCopy({ rejectClipboard: false, execResult: true, execThrows: false }), true);
    await waitForCopyResult('Code copied.', { fallback: false });
    let result = await copySnapshot();
    assert.equal(result.activeIsCopyButton, true);
    assert.equal(result.textareaCount, 0);
    assert.equal(result.clipboardValue, result.renderedSource);
    assert.equal(result.execObserved, null);

    // A rejected Clipboard API must use the temporary textarea, then restore focus.
    assert.equal(await clickCopy({ rejectClipboard: true, execResult: true, execThrows: false }), true);
    await waitForCopyResult('Code copied.', { fallback: true });
    result = await copySnapshot();
    assert.equal(result.activeIsCopyButton, true);
    assert.equal(result.textareaCount, 0, 'fallback textarea must be removed');
    assert.equal(result.execObserved?.command, 'copy');
    assert.equal(result.execObserved?.activeTag, 'TEXTAREA', 'fallback must select the temporary textarea');
    assert.equal(result.execObserved?.activeValue, result.renderedSource);
    assert.equal(result.clipboardValue, result.renderedSource);

    // Failure must still clean up and return focus to the original control.
    assert.equal(await clickCopy({ rejectClipboard: true, execResult: false, execThrows: false }), true);
    await waitForCopyResult('Could not copy code.', { fallback: true });
    result = await copySnapshot();
    assert.equal(result.activeIsCopyButton, true);
    assert.equal(result.textareaCount, 0);
    assert.equal(result.execObserved?.activeTag, 'TEXTAREA');
    assert.equal(result.execObserved?.activeValue, result.renderedSource);

    // A thrown execCommand error must also clean up and restore focus.
    assert.equal(await clickCopy({ rejectClipboard: true, execResult: true, execThrows: true }), true);
    await waitForCopyResult('Could not copy code.', { fallback: true });
    result = await copySnapshot();
    assert.equal(result.activeIsCopyButton, true);
    assert.equal(result.textareaCount, 0);
    assert.equal(result.execObserved?.activeTag, 'TEXTAREA');
    assert.equal(result.execObserved?.activeValue, result.renderedSource);
    assert.equal(pageExceptions.length, 0, `uncaught renderer exceptions: ${pageExceptions.slice(0, 3).join('\n')}`);
  } finally {
    await quitHarness();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
