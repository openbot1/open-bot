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
const CDP_PORT = 10300 + (process.pid % 900);
const JS_TIMEOUT_MS = 15000;
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-plugin-marketplace-async-'));
const bundlePath = path.join(tmpDir, 'bundle.js');

let child = null;
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];

function evalJs(expression) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('CDP evaluate timed out: ' + expression.slice(0, 120)));
    }, JS_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error('CDP ' + (message.error.message || JSON.stringify(message.error))));
      const details = message.result && message.result.exceptionDetails;
      if (details) return reject(new Error('evaluate threw: ' + JSON.stringify(details).slice(0, 500)));
      resolve(message.result && message.result.result && message.result.result.value);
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
        pageExceptions.push(JSON.stringify(message.params && message.params.exceptionDetails || message).slice(0, 1000));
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
  while (Date.now() < deadline) {
    try {
      const targets = await (await fetch('http://127.0.0.1:' + CDP_PORT + '/json/list')).json();
      const page = targets.find((target) => target.type === 'page' && target.url.includes('harness.html'));
      if (page) { pageUrl = page.webSocketDebuggerUrl; break; }
    } catch {
      // DevTools may not have started listening yet.
    }
    await sleep(400);
  }
  assert.ok(pageUrl, 'CDP page target did not appear within ' + (CDP_DEADLINE_MS / 1000) + 's');
  await attachWs(pageUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
  const mountDeadline = Date.now() + 30000;
  while (Date.now() < mountDeadline) {
    if (await evalJs("typeof window.__mountPluginMarketplace === 'function'")) return;
    await sleep(300);
  }
  throw new Error('plugin marketplace harness did not expose its mount function');
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-plugin-marketplace-async-harness',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.js'), [
    "const { app, BrowserWindow } = require('electron');",
    "const path = require('node:path');",
    "app.whenReady().then(() => {",
    "  const win = new BrowserWindow({",
    "    width: 1100, height: 800,",
    "    webPreferences: { contextIsolation: true, nodeIntegration: false },",
    "  });",
    "  win.loadFile(path.join(__dirname, 'harness.html'));",
    "});",
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), [
    '<!doctype html>',
    '<meta charset="utf-8">',
    '<title>Plugin marketplace async renderer harness</title>',
    '<div id="root"></div>',
    '<script src="./bundle.js"></script>',
  ].join('\n'), 'utf8');
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'plugin-marketplace-async-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  child = spawn(ELECTRON, [tmpDir, '--no-sandbox', '--remote-debugging-port=' + CDP_PORT], {
    cwd: tmpDir,
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => {});
  await connectCdp();
}

async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  pending.clear();
  if (!child) return;
  const processToStop = child;
  child = null;
  const exited = new Promise((resolve) => processToStop.once('exit', resolve));
  processToStop.kill('SIGTERM');
  await Promise.race([exited, sleep(5000).then(() => processToStop.kill('SIGKILL'))]);
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evalJs(expression);
      if (last) return last;
    } catch {
      // React may be between commits.
    }
    await sleep(250);
  }
  throw new Error('timed out waiting for ' + label + '; last value: ' + JSON.stringify(last));
}

const clickTestId = (id) => (
  '(() => {' +
  ' const element = document.querySelector("[data-testid=' + id + ']");' +
  ' if (!(element instanceof HTMLButtonElement) || element.disabled) return false;' +
  ' element.click(); return true;' +
  '})()'
);

test.before(async () => {
  if (hasDisplay) await launchHarness();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, 'renderer threw: ' + pageExceptions.slice(0, 3).join('\n'));
});

test('real Electron marketplace keeps permission review current, keyboard reachable, and errors redacted', {
  skip: !hasDisplay,
}, async () => {
  assert.equal(await evalJs('window.__mountPluginMarketplace()'), true, 'mounting the real component');
  await waitFor('!!document.querySelector("[data-testid=plugin-marketplace-review-plugin-a]")', 10000, 'catalog to load');

  const persistentLiveRegions = await evalJs('(() => {' +
    'const notice = document.querySelector("[data-testid=plugin-marketplace-notice-status]");' +
    'const review = document.querySelector("[data-testid=plugin-marketplace-review-loading]");' +
    'return {' +
    'notice: notice && {role: notice.getAttribute("role"), live: notice.getAttribute("aria-live"), atomic: notice.getAttribute("aria-atomic"), text: notice.textContent.trim()},' +
    'review: review && {role: review.getAttribute("role"), live: review.getAttribute("aria-live"), atomic: review.getAttribute("aria-atomic"), text: review.textContent.trim()}' +
    '};' +
  '})()');
  assert.deepEqual(persistentLiveRegions, {
    notice: { role: 'status', live: 'polite', atomic: 'true', text: '' },
    review: { role: 'status', live: 'polite', atomic: 'true', text: '' },
  }, 'both polite live-region containers are mounted and empty before either message is needed');

  const accessibleButton = await evalJs('(() => {' +
    'const button = document.querySelector("[data-testid=plugin-marketplace-review-plugin-a]");' +
    'return button && {' +
    'tag: button.tagName,' +
    'expanded: button.getAttribute("aria-expanded"),' +
    'label: button.getAttribute("aria-label"),' +
    'controls: button.getAttribute("aria-controls"),' +
    'regionExists: !!document.querySelector("#plugin-marketplace-permission-review"),' +
    'regionHidden: document.querySelector("#plugin-marketplace-permission-review")?.hidden ?? false' +
    '};' +
  '})()');
  assert.deepEqual(accessibleButton, {
    tag: 'BUTTON',
    expanded: 'false',
    label: 'Quyền: Plugin A',
    controls: 'plugin-marketplace-permission-review',
    regionExists: true,
    regionHidden: true,
  }, 'permission review is a named disclosure with a persistent, collapsed target');

  assert.equal(await evalJs(clickTestId('plugin-marketplace-review-plugin-a')), true, 'selecting Plugin A');
  assert.equal(await evalJs('document.querySelector("#plugin-marketplace-permission-review")?.hidden === false'), true, 'the persistent aria-controls region expands while review is pending');
  assert.equal(await evalJs('document.querySelector("[data-testid=plugin-marketplace-review-plugin-a]")?.getAttribute("aria-expanded") === "true"'), true, 'the permission review toggle exposes its expanded state');
  assert.equal(await evalJs('document.querySelector("[data-testid=plugin-marketplace-review-loading]")?.textContent.trim().length > 0'), true, 'the persistent review live region announces the pending state');
  assert.equal(await evalJs(clickTestId('plugin-marketplace-review-plugin-b')), true, 'selecting Plugin B before A resolves');
  assert.equal(await evalJs("window.__resolvePluginReview('network', 'NETWORK_REVIEW_CURRENT')"), true, 'resolving B first');
  await waitFor("document.body.textContent.includes('NETWORK_REVIEW_CURRENT')", 10000, 'Plugin B review');
  await waitFor('document.querySelector("[data-testid=plugin-marketplace-review-loading]")?.textContent.trim() === ""', 10000, 'review loading announcement to clear without unmounting its live region');
  assert.equal(await evalJs("window.__resolvePluginReview('fs', 'FILESYSTEM_REVIEW_STALE')"), true, 'resolving stale A later');
  await sleep(300);
  assert.equal(await evalJs("document.body.textContent.includes('NETWORK_REVIEW_CURRENT')"), true, 'current review remains visible');
  assert.equal(await evalJs("document.body.textContent.includes('FILESYSTEM_REVIEW_STALE')"), false, 'stale review is discarded');

  assert.equal(await evalJs(clickTestId('plugin-marketplace-install-plugin-b')), true, 'installing the template fixture');
  await waitFor('document.querySelector("[data-testid=plugin-marketplace-notice-status]")?.textContent.trim().length > 0', 10000, 'installation notice to populate its already-mounted live region');
  assert.equal(await evalJs('document.querySelector("[data-testid=plugin-marketplace-notice-status]")?.getAttribute("aria-live") === "polite"'), true, 'installation notice keeps its polite live-region semantics');

  await evalJs("window.__setPluginToggleError('provider rejected api_key=sk-live-test-value')");
  assert.equal(await evalJs(clickTestId('plugin-marketplace-toggle-plugin-a')), true, 'toggling installed plugin');
  await waitFor('!!document.querySelector("[data-testid=plugin-marketplace-action-error]")', 10000, 'action error alert');
  assert.equal(await evalJs('document.querySelector("[data-testid=plugin-marketplace-action-error]").textContent.trim()'), '<redacted>', 'credential-bearing IPC error is redacted');
  assert.equal(await evalJs("document.body.textContent.includes('sk-live-test-value')"), false, 'raw credential does not reach the renderer');

  assert.equal(await evalJs(clickTestId('plugin-marketplace-review-plugin-a')), true, 'requesting a permission review again');
  assert.equal(await evalJs("window.__rejectPluginReview('fs', 'provider rejected auth_token: fake-value')"), true, 'rejecting the permission review with a credential-bearing error');
  await waitFor('!!document.querySelector("[data-testid=plugin-marketplace-review-error]")', 10000, 'permission-review error alert');
  assert.equal(await evalJs('document.querySelector("[data-testid=plugin-marketplace-review-error]").textContent.trim()'), '<redacted>', 'permission-review failure is redacted and surfaced');
  assert.equal(await evalJs("document.body.textContent.includes('fake-value')"), false, 'permission-review credential does not reach the renderer');

  assert.equal(await evalJs(clickTestId('plugin-marketplace-review-plugin-a')), true, 'starting another review before unmount');
  await evalJs('window.__unmountPluginMarketplace()');
  assert.equal(await evalJs("window.__resolvePluginReview('fs', 'AFTER_UNMOUNT')"), true, 'resolving after unmount');
  await sleep(250);
  assert.equal(await evalJs("document.body.textContent.includes('AFTER_UNMOUNT')"), false, 'post-unmount result does not render');
});
