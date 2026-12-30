import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { readDevToolsPort } from './cdp-active-port.mjs';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = process.platform === 'win32'
  ? path.join(REPO, 'node_modules', 'electron', 'dist', 'electron.exe')
  : process.platform === 'darwin'
    ? path.join(REPO, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
    : path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const ARTIFACT_DIR = path.join(REPO, 'artifacts', 'ui-acceptance', 'a2a-task-result-copy');
const hasDisplay = process.platform !== 'linux' || Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-a2a-copy-electron-'));
const userDataDir = path.join(tmpDir, 'user-data');
const bundlePath = path.join(tmpDir, 'bundle.js');

let child = null;
let childSpawnError = null;
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];
const screenshots = [];
const interactions = {
  clipboardSuccess: false,
  selectionFallbackSuccess: false,
  clipboardFailureAnnouncement: false,
  staleCompletionIgnored: false,
  staleAgentSwitchIgnored: false,
  staleSendCompletionIgnored: false,
  focusRestoredAfterFallback: false,
};

function evalJs(expression) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('A2A copy CDP evaluation timed out: ' + expression.slice(0, 100)));
    }, 15_000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error('CDP: ' + (message.error.message ?? JSON.stringify(message.error))));
      if (message.result?.exceptionDetails) {
        return reject(new Error('Renderer evaluation threw: ' + JSON.stringify(message.result.exceptionDetails).slice(0, 500)));
      }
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
    ws.onerror = () => reject(new Error('A2A copy CDP websocket failed to open'));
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
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  let lastError = null;
  while (Date.now() < deadline) {
    if (childSpawnError) {
      throw new Error(`Electron failed to spawn: ${childSpawnError.name}: ${childSpawnError.message}`);
    }
    if (child && child.exitCode !== null) {
      throw new Error(`Electron exited before CDP was ready (code=${child.exitCode}, signal=${child.signalCode ?? 'none'})`);
    }
    try {
      const port = await readDevToolsPort(userDataDir);
      if (port !== null) {
        const response = await fetch('http://127.0.0.1:' + port + '/json/list');
        if (response.ok) {
          const targets = await response.json();
          const page = targets.find((target) => target.type === 'page' && target.url.includes('harness.html'));
          if (page) {
            pageUrl = page.webSocketDebuggerUrl;
            break;
          }
        } else {
          lastError = 'HTTP ' + response.status;
        }
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await sleep(400);
  }
  assert.ok(pageUrl, 'A2A copy harness did not appear within CDP deadline: ' + (lastError ?? 'no page target'));
  await attachWs(pageUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-a2a-task-result-copy-harness',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.js'), [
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
    '<title>A2A task result copy acceptance</title>',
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
    entryPoints: [path.join(REPO, 'tests/fixtures/a2a-task-result-copy-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  assert.ok(fs.existsSync(ELECTRON), `Electron runtime binary is missing for ${process.platform}: ${ELECTRON}`);
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.rmSync(path.join(userDataDir, 'DevToolsActivePort'), { force: true });
  const args = [tmpDir, '--remote-debugging-port=0', '--user-data-dir=' + userDataDir];
  if (process.platform === 'linux') args.splice(1, 0, '--no-sandbox');
  childSpawnError = null;
  child = spawn(ELECTRON, args, {
    cwd: tmpDir,
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.once('error', (error) => { childSpawnError = error; });
  child.stderr.on('data', () => {});
  await connectCdp();
  await waitFor('typeof window.__mountA2aTaskResultCopy === "function"', 30_000, 'A2A copy harness registration');
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evalJs(expression);
      if (last) return last;
    } catch {
      // React may still be committing a state update.
    }
    await sleep(150);
  }
  throw new Error('Timed out waiting for ' + label + '; last=' + JSON.stringify(last));
}

async function click(selector) {
  return evalJs('(() => { const el = document.querySelector(' + JSON.stringify(selector) + '); if (!el || el.disabled) return false; el.click(); return true; })()');
}

async function setInputValue(selector, value) {
  return evalJs('(() => { const el = document.querySelector(' + JSON.stringify(selector) + '); if (!el) return false; const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; setter.call(el, ' + JSON.stringify(value) + '); el.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
}

async function setViewport(width, height) {
  const id = nextId++;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('A2A copy viewport update timed out'));
    }, 10_000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) {
        reject(new Error('CDP viewport update failed: ' + (message.error.message ?? JSON.stringify(message.error))));
        return;
      }
      resolve(true);
    });
    ws.send(JSON.stringify({
      id,
      method: 'Emulation.setDeviceMetricsOverride',
      params: { width, height, deviceScaleFactor: 1, mobile: false },
    }));
  });
}

async function captureScreenshot(name, width, height) {
  const id = nextId++;
  const data = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('A2A copy screenshot timed out: ' + name));
    }, 15_000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) {
        reject(new Error('CDP screenshot failed: ' + (message.error.message ?? JSON.stringify(message.error))));
        return;
      }
      resolve(message.result?.data ?? null);
    });
    ws.send(JSON.stringify({
      id,
      method: 'Page.captureScreenshot',
      params: { format: 'png', captureBeyondViewport: false },
    }));
  });
  assert.ok(data, 'CDP screenshot should return PNG data: ' + name);
  const bytes = Buffer.from(data, 'base64');
  assert.equal(bytes.readUInt32BE(16), width, 'screenshot width: ' + name);
  assert.equal(bytes.readUInt32BE(20), height, 'screenshot height: ' + name);
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  fs.writeFileSync(path.join(ARTIFACT_DIR, name), bytes);
  screenshots.push(name);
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
  const hasExited = () => proc.exitCode !== null || proc.signalCode !== null;
  const exited = hasExited() ? Promise.resolve() : new Promise((resolve) => proc.once('exit', resolve));
  if (!hasExited()) {
    proc.kill('SIGTERM');
    const graceful = await Promise.race([exited.then(() => true), sleep(5_000).then(() => false)]);
    if (!graceful && !hasExited()) {
      proc.kill('SIGKILL');
      await Promise.race([exited, sleep(3_000)]);
    }
  }
  await sleep(process.platform === 'win32' ? 500 : 100);
}

async function removeTempDirectory(dir) {
  const retries = process.platform === 'win32' ? 10 : 3;
  let lastError;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 200 });
      return;
    } catch (error) {
      lastError = error;
      if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(error?.code) || attempt === retries - 1) throw error;
      await sleep(process.platform === 'win32' ? 250 * (attempt + 1) : 100 * (attempt + 1));
    }
  }
  if (lastError) throw lastError;
}

test.before(async () => {
  if (hasDisplay) await launchHarness();
});

test.after(async () => {
  try {
    await quitApp();
  } finally {
    await removeTempDirectory(tmpDir);
    if (hasDisplay) {
      assert.equal(pageExceptions.length, 0, 'A2A task-result renderer must not throw: ' + pageExceptions.slice(0, 3).join('\n'));
    }
    if (screenshots.length > 0) {
      const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim();
      if (process.env.A2A_COPY_EVIDENCE_HEAD_SHA) assert.equal(revision, process.env.A2A_COPY_EVIDENCE_HEAD_SHA, 'manifest is bound to the exact workflow head');
      fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
      fs.writeFileSync(path.join(ARTIFACT_DIR, 'manifest.json'), JSON.stringify({
        revision,
        runtime: 'real Electron / Chromium DevTools Protocol',
        screenshots,
        interactions,
      }, null, 2) + '\n', 'utf8');
    }
  }
});

test('A2A task-result copy preserves exact text, fallback focus and responsive layout in real Electron', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs('window.__mountA2aTaskResultCopy()'), true);
  await waitFor('document.querySelector("[data-testid=a2a-open-trial]") !== null', 10_000, 'trusted A2A agent');
  await waitFor('document.querySelector(".main fieldset input[type=checkbox]") !== null', 10_000, 'A2A network policy controls');
  assert.equal(await click('[data-testid="a2a-open-trial"]'), true);
  assert.equal(await setInputValue('[data-testid="a2a-trial-message"]', 'Summarize this test paragraph.'), true);
  assert.equal(await click('[data-testid="a2a-send-trial"]'), true);
  await waitFor('document.querySelector("[data-testid=a2a-task-result]") !== null', 5_000, 'A2A task result');

  await evalJs('window.__a2aClipboardWrites = []; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value) => { window.__a2aClipboardWrites.push(value); } } }); document.execCommand = () => false;');
  const copyA11y = await evalJs('(() => { const button = document.querySelector("[data-testid=a2a-copy-task-result]"); const status = document.querySelector("[data-testid=a2a-copy-task-result-status]"); return { label: button?.getAttribute("aria-label"), role: status?.getAttribute("role"), live: status?.getAttribute("aria-live"), atomic: status?.getAttribute("aria-atomic"), rendered: document.querySelector(".a2a-task-result__content")?.textContent }; })()');
  assert.deepEqual(copyA11y, {
    label: 'Copy result',
    role: 'status',
    live: 'polite',
    atomic: 'true',
    rendered: 'Deterministic A2A task result.',
  });
  assert.equal(await click('[data-testid="a2a-copy-task-result"]'), true);
  await waitFor('document.querySelector("[data-testid=a2a-copy-task-result-status]")?.textContent?.trim() === "Copied to clipboard."', 5_000, 'successful copy announcement');
  assert.deepEqual(await evalJs('window.__a2aClipboardWrites'), ['Deterministic A2A task result.'], 'copy must write exactly the displayed result');
  interactions.clipboardSuccess = true;

  await setViewport(1280, 850);
  await evalJs('document.querySelector("[data-testid=a2a-task-result]")?.scrollIntoView({ block: "center" })');
  await sleep(200);
  await captureScreenshot('a2a-task-result-copy-desktop-1280x850.png', 1280, 850);

  await setViewport(390, 844);
  await sleep(200);
  const mobile = await evalJs('(() => { const button = document.querySelector("[data-testid=a2a-copy-task-result]"); const rect = button?.getBoundingClientRect(); return { visible: !!rect && rect.width > 0 && rect.height > 0, right: rect?.right ?? -1, viewport: document.documentElement.clientWidth, pageWidth: document.documentElement.scrollWidth }; })()');
  assert.equal(mobile.visible, true, 'copy control remains visible at phone width');
  assert.ok(mobile.right <= mobile.viewport + 1, 'copy control stays inside the phone viewport');
  assert.ok(mobile.pageWidth <= mobile.viewport + 1, 'task result does not introduce page-level horizontal overflow');
  await evalJs('document.querySelector("[data-testid=a2a-task-result]")?.scrollIntoView({ block: "center" })');
  await sleep(150);
  await captureScreenshot('a2a-task-result-copy-mobile-390x844.png', 390, 844);

  await setViewport(1280, 850);
  const fallbackSetup = await evalJs('(() => { window.__a2aExecCommandCalls = 0; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("clipboard permission denied"); } } }); document.execCommand = () => { window.__a2aExecCommandCalls += 1; return true; }; const button = document.querySelector("[data-testid=a2a-copy-task-result]"); button.focus(); button.click(); return document.activeElement === button; })()');
  assert.equal(fallbackSetup, true, 'copy button receives focus before fallback');
  await waitFor('document.querySelector("[data-testid=a2a-copy-task-result-status]")?.textContent?.trim() === "Copied to clipboard."', 5_000, 'selection fallback success announcement');
  assert.equal(await evalJs('window.__a2aExecCommandCalls'), 1, 'selection-based fallback runs exactly once');
  assert.equal(await evalJs('document.activeElement === document.querySelector("[data-testid=a2a-copy-task-result]")'), true, 'selection fallback restores keyboard focus');
  interactions.selectionFallbackSuccess = true;
  interactions.focusRestoredAfterFallback = true;

  await evalJs('Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("clipboard permission denied"); } } }); document.execCommand = () => false;');
  assert.equal(await click('[data-testid="a2a-copy-task-result"]'), true);
  await waitFor('document.querySelector("[data-testid=a2a-copy-task-result-status]")?.textContent?.trim() === "Could not copy the result."', 5_000, 'honest clipboard failure announcement');
  interactions.clipboardFailureAnnouncement = true;

  await evalJs('window.__pendingClipboardResolve = null; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => new Promise((resolve) => { window.__pendingClipboardResolve = resolve; }) } }); document.execCommand = () => false;');
  await evalJs('document.querySelector("[data-testid=a2a-copy-task-result]")?.click()');
  await waitFor('typeof window.__pendingClipboardResolve === "function"', 2_000, 'pending clipboard promise');
  await setInputValue('[data-testid="a2a-trial-message"]', 'Run a second deterministic task.');
  assert.equal(await click('[data-testid="a2a-send-trial"]'), true, 'new task supersedes the in-flight copy');
  await waitFor('document.querySelector(".a2a-task-result__content")?.textContent === "Updated A2A task result."', 5_000, 'updated A2A task result');
  await evalJs('window.__pendingClipboardResolve()');
  await sleep(250);
  const staleStatus = await evalJs('document.querySelector("[data-testid=a2a-copy-task-result-status]")?.textContent?.trim() ?? ""');
  assert.equal(staleStatus, '', 'stale clipboard completion cannot announce success for a replaced result');
  interactions.staleCompletionIgnored = true;

  // Switching agents must invalidate a pending clipboard completion and remove
  // the old result before another peer's trial is shown.
  await evalJs('window.__pendingClipboardResolve = null; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => new Promise((resolve) => { window.__pendingClipboardResolve = resolve; }) } }); document.execCommand = () => false;');
  await evalJs('document.querySelector("[data-testid=a2a-copy-task-result]")?.click()');
  await waitFor('typeof window.__pendingClipboardResolve === "function"', 2_000, 'clipboard completion before agent switch');
  assert.equal(await click('[data-testid="a2a-open-trial"][data-agent-url="http://127.0.0.1:9002/"]'), true);
  await waitFor('document.querySelector("[data-testid=a2a-task-result]") === null', 2_000, 'old agent result cleared');
  await evalJs('window.__pendingClipboardResolve()');
  await sleep(200);
  assert.equal(await evalJs('document.querySelector("[data-testid=a2a-copy-task-result-status]") === null'), true, 'old copy completion cannot announce under another agent');
  interactions.staleAgentSwitchIgnored = true;

  // A slow send from one peer must not populate the trial panel after the user
  // selects another peer while the request is still pending.
  assert.equal(await setInputValue('[data-testid="a2a-trial-message"]', 'deferred A2A trial'), true);
  assert.equal(await click('[data-testid="a2a-send-trial"]'), true);
  await waitFor('typeof window.__resolveDeferredA2aSend === "function"', 2_000, 'deferred A2A send');
  assert.equal(await click('[data-testid="a2a-open-trial"][data-agent-url="http://127.0.0.1:9001/"]'), true);
  assert.equal(await evalJs('document.querySelector("[data-testid=a2a-send-trial]")?.disabled'), false, 'changing agent releases the old sending state');
  await evalJs('window.__resolveDeferredA2aSend()');
  await sleep(200);
  assert.equal(await evalJs('document.querySelector("[data-testid=a2a-task-result]") === null'), true, 'stale send response cannot populate a different agent trial');
  interactions.staleSendCompletionIgnored = true;
});
