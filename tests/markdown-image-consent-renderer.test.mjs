/**
 * Real Electron renderer test for explicit remote Markdown image consent.
 * A local HTTP server records image requests; no request may occur until the
 * user activates Load image. The packaged renderer CSP is mirrored verbatim.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { readDevToolsPort } from './cdp-active-port.mjs';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmpDir = mkdtempSync(path.join(tmpdir(), 'open-bot-markdown-image-consent-'));
const userDataDir = path.join(tmpDir, 'user-data');
const bundlePath = path.join(tmpDir, 'bundle.js');
const server = createServer();
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p7cAAAAASUVORK5CYII=',
  'base64',
);

let requestCount = 0;
let lastReferer = null;
let lastRequestPath = null;
let child = null;
let childExit = null;
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];

server.on('request', (req, res) => {
  if (req.url !== '/pixel.png' && req.url !== '/pixel-next.png') {
    res.writeHead(404).end();
    return;
  }
  requestCount += 1;
  lastReferer = req.headers.referer ?? null;
  lastRequestPath = req.url;
  res.writeHead(200, {
    'content-type': 'image/png',
    'content-length': png.length,
    'cache-control': 'no-store',
  });
  res.end(png);
});

function evaluate(expression) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP evaluate timed out: ${expression.slice(0, 120)}`));
    }, 15_000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({
      id,
      method: 'Runtime.evaluate',
      params: { expression, awaitPromise: true, returnByValue: true },
    }));
  });
}

function attachDebugger(url) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(url);
    const timer = setTimeout(() => reject(new Error('DevTools websocket did not open')), 5_000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('DevTools websocket failed to open'));
    }, { once: true });
    ws.addEventListener('message', (event) => {
      let message;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (message.method === 'Runtime.exceptionThrown') {
        pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1000));
        return;
      }
      if (!message.id || !pending.has(message.id)) return;
      const item = pending.get(message.id);
      pending.delete(message.id);
      clearTimeout(item.timer);
      if (message.error) item.reject(new Error(message.error.message ?? 'CDP request failed'));
      else if (message.result?.exceptionDetails) item.reject(new Error(JSON.stringify(message.result.exceptionDetails).slice(0, 800)));
      else item.resolve(message.result?.result?.value);
    });
    ws.addEventListener('close', () => {
      for (const [id, item] of pending) {
        clearTimeout(item.timer);
        item.reject(new Error('DevTools websocket closed'));
        pending.delete(id);
      }
    });
  });
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let targetUrl = null;
  let lastError = null;
  while (Date.now() < deadline) {
    if (childExit) break;
    try {
      const port = await readDevToolsPort(userDataDir);
      if (port === null) {
        lastError = 'DevToolsActivePort not published';
      } else {
        const response = await fetch(`http://127.0.0.1:${port}/json/list`);
        if (response.ok) {
          const targets = await response.json();
          const page = targets.find((item) => item.type === 'page' && item.url.includes('harness.html'));
          if (page) {
            targetUrl = page.webSocketDebuggerUrl;
            break;
          }
        } else {
          lastError = `DevTools HTTP ${response.status}`;
        }
      }
    } catch (error) {
      lastError = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    }
    await sleep(250);
  }
  assert.ok(targetUrl, `DevTools page not ready: ${lastError ?? 'no target'}; childExit=${JSON.stringify(childExit)}`);
  await attachDebugger(targetUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
  const mountDeadline = Date.now() + 15_000;
  while (Date.now() < mountDeadline) {
    if (await evaluate(`typeof window.__mountMarkdown === 'function'`)) return;
    await sleep(200);
  }
  throw new Error('Markdown image consent harness did not mount');
}

async function launchHarness() {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const imageUrl = `http://127.0.0.1:${address.port}/pixel.png`;

  writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-markdown-image-consent-harness',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  writeFileSync(path.join(tmpDir, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 900,
    height: 700,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'harness.html'));
});
`, 'utf8');
  writeFileSync(path.join(tmpDir, 'harness.html'), `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; worker-src 'self'; img-src 'self' data: http: https:; object-src 'none'; base-uri 'self'; form-action 'none'">
<title>Markdown remote image consent</title>
<link rel="stylesheet" href="./styles.css">
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');
  copyFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), path.join(tmpDir, 'styles.css'));
  mkdirSync(userDataDir, { recursive: true });
  await build({
    entryPoints: [path.join(REPO, 'tests/fixtures/markdown-image-consent-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  child = spawn(ELECTRON, [
    tmpDir,
    ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
  ], {
    cwd: tmpDir,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.stderr.on('data', () => {});
  child.once('error', (error) => { childExit = { error: String(error) }; });
  child.once('exit', (code, signal) => { childExit = { code, signal }; });
  await connectCdp();
  await evaluate(`window.__markdownImageUrl = ${JSON.stringify(imageUrl)}`);
}

function waitForExit(proc, timeoutMs) {
  if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      proc.off('exit', onExit);
      resolve(false);
    }, timeoutMs);
    proc.once('exit', onExit);
    if (proc.exitCode !== null || proc.signalCode !== null) onExit();
  });
}

async function quitApp() {
  if (ws) {
    try { ws.close(); } catch { /* already closed */ }
    ws = null;
  }
  for (const [id, item] of pending) {
    clearTimeout(item.timer);
    item.reject(new Error('Electron harness is shutting down'));
    pending.delete(id);
  }
  if (child && child.exitCode === null && child.signalCode === null) {
    const proc = child;
    if (process.platform !== 'win32' && proc.pid) {
      try { process.kill(-proc.pid, 'SIGTERM'); } catch { proc.kill('SIGTERM'); }
    } else {
      proc.kill('SIGTERM');
    }
    if (!(await waitForExit(proc, 5_000))) {
      if (process.platform !== 'win32' && proc.pid) {
        try { process.kill(-proc.pid, 'SIGKILL'); } catch { proc.kill('SIGKILL'); }
      } else {
        proc.kill('SIGKILL');
      }
      assert.equal(await waitForExit(proc, 5_000), true, 'Electron harness must stop after SIGKILL');
    }
  }
  child = null;
}

async function waitFor(expression, label, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await evaluate(expression);
    if (last) return last;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}; last=${JSON.stringify(last)}`);
}

test.before(async () => {
  if (hasDisplay) await launchHarness();
});

test.after(async () => {
  try {
    await quitApp();
  } finally {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    rmSync(tmpDir, { recursive: true, force: true });
    assert.equal(pageExceptions.length, 0, `Renderer exceptions: ${pageExceptions.slice(0, 3).join('\\n')}`);
  }
});

test('renderer requests a remote Markdown image only after explicit consent', { skip: !hasDisplay }, async () => {
  const imageUrl = await evaluate('window.__markdownImageUrl');
  assert.equal(await evaluate(`window.__mountMarkdown(${JSON.stringify(imageUrl)})`), true);
  await waitFor(`document.querySelector('.md-image-consent') !== null`, 'remote image consent surface');

  await sleep(500);
  assert.equal(requestCount, 0, 'mounting the Markdown message must not issue an image request');
  assert.equal(await evaluate(`document.querySelector('.md-image-consent img') === null`), true, 'no remote img element exists before consent');

  await evaluate(`document.querySelector('.md-image-load').click()`);
  await waitFor(`(() => { const image = document.querySelector('.md-image-figure img'); return Boolean(image && image.complete && image.naturalWidth === 1); })()`, 'consented remote image to load');

  assert.equal(requestCount, 1, 'one explicit click must issue one remote image request');
  const referrerPolicy = await evaluate(`document.querySelector('.md-image-figure img').referrerPolicy`);
  assert.equal(referrerPolicy, 'no-referrer', 'remote image request must not send a document referrer');
  assert.equal(lastReferer, null, 'local server must observe no Referer header');

  const nextImageUrl = new URL('/pixel-next.png', imageUrl).toString();
  assert.equal(await evaluate(`window.__mountMarkdown(${JSON.stringify(nextImageUrl)})`), true);
  await waitFor(`document.querySelector('.md-image-consent') !== null`, 'new Markdown image must ask for consent again');
  await sleep(500);
  assert.equal(requestCount, 1, 'changing the image URL must not reuse consent from the previous URL');
  assert.equal(await evaluate(`document.querySelector('.md-image-consent img') === null`), true);
  await evaluate(`document.querySelector('.md-image-load').click()`);
  await waitFor(`(() => { const image = document.querySelector('.md-image-figure img'); return Boolean(image && image.complete && image.naturalWidth === 1); })()`, 'second consented Markdown image to load');
  assert.equal(requestCount, 2, 'the new URL loads only after its own click');
  assert.equal(lastRequestPath, '/pixel-next.png');
  assert.equal(lastReferer, null);

  await evaluate(`document.querySelector('.md-image-hide').click()`);
  await waitFor(`document.querySelector('.md-image-consent') !== null`, 'second image consent surface after hide');
  assert.equal(requestCount, 2, 'hiding the second image must not trigger another request');

  requestCount = 0;
  lastReferer = null;
  lastRequestPath = null;
  assert.equal(await evaluate(`window.__mountMcpAppImage(${JSON.stringify(imageUrl)})`), true);
  await waitFor(`document.querySelector('.md-image-consent') !== null`, 'MCP Apps V2 remote image consent surface');
  await sleep(500);
  assert.equal(requestCount, 0, 'mounting a structured MCP Apps image must not issue a request');
  await evaluate(`document.querySelector('.md-image-load').click()`);
  await waitFor(`(() => { const image = document.querySelector('.md-image-figure img'); return Boolean(image && image.complete && image.naturalWidth === 1); })()`, 'consented MCP Apps remote image to load');
  assert.equal(requestCount, 1, 'one explicit MCP Apps click must issue one request');
  assert.equal(lastReferer, null, 'MCP Apps remote images must not send a Referer header');

  const nextMcpImageUrl = new URL('/pixel-next.png', imageUrl).toString();
  assert.equal(await evaluate(`window.__mountMcpAppImage(${JSON.stringify(nextMcpImageUrl)})`), true);
  await waitFor(`document.querySelector('.md-image-consent') !== null`, 'new MCP Apps image must ask for consent again');
  await sleep(500);
  assert.equal(requestCount, 1, 'MCP Apps image URL changes must not inherit previous consent');
  await evaluate(`document.querySelector('.md-image-load').click()`);
  await waitFor(`(() => { const image = document.querySelector('.md-image-figure img'); return Boolean(image && image.complete && image.naturalWidth === 1); })()`, 'second consented MCP Apps image to load');
  assert.equal(requestCount, 2, 'the new MCP Apps URL loads only after its own click');
  assert.equal(lastRequestPath, '/pixel-next.png');
  assert.equal(lastReferer, null);

});
