/**
 * Real Electron / Chromium visual smoke for renderer-side tool/event redaction.
 * Synthetic credential-shaped values are asserted absent from the DOM.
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
import { readDevToolsPort } from './cdp-active-port.mjs';
import { processGroupExists, signalAppProcessTree, waitForExit, waitForProcessGroupExit } from './process-tree.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-tool-redaction-visual-'));
const profileDir = path.join(tmpDir, 'electron-cdp-profile');
const bundlePath = path.join(tmpDir, 'bundle.js');

let child = null;
let childExit = null;
let childSpawnError = null;
let childStderr = '';
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];

function cdpCall(method, params = {}, timeoutMs = 15_000) {
  const socket = ws;
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return Promise.reject(new Error('CDP page websocket is not open'));
  }
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP command timed out: ${method}`));
    }, timeoutMs);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP ${method}: ${message.error.message ?? JSON.stringify(message.error)}`));
      resolve(message.result ?? {});
    });
    try {
      socket.send(JSON.stringify({ id, method, params }));
    } catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(error);
    }
  });
}

async function evalJs(expression, timeoutMs = 15_000) {
  const result = await cdpCall('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  }, timeoutMs);
  if (result.exceptionDetails) throw new Error(`Renderer evaluation failed: ${JSON.stringify(result.exceptionDetails).slice(0, 700)}`);
  return result.result?.value;
}

function attachWs(pageUrl) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(pageUrl);
    ws = socket;
    let opened = false;
    socket.onopen = () => { opened = true; resolve(); };
    socket.onerror = () => {
      if (!opened) reject(new Error('CDP websocket failed to open'));
    };
    socket.onclose = () => {
      if (ws === socket) ws = null;
      for (const [id, handler] of pending) handler({ error: { message: `CDP websocket closed before response ${id}` } });
      pending.clear();
      if (!opened) reject(new Error('CDP websocket closed before opening'));
    };
    socket.onmessage = (event) => {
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
  let port = null;
  let lastTargets = [];
  let lastError = null;
  while (Date.now() < deadline) {
    if (childSpawnError || childExit) break;
    port = readDevToolsPort(profileDir, undefined, childStderr);
    if (port === null) {
      await sleep(300);
      continue;
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (!response.ok) {
        lastError = `DevTools HTTP ${response.status}`;
        await sleep(300);
        continue;
      }
      const targets = await response.json();
      lastTargets = targets.slice(0, 6).map((item) => ({ type: item.type, url: item.url }));
      const page = targets.find((item) => item.type === 'page' && item.url.includes('tool-redaction-evidence.html'));
      if (!page) {
        await sleep(300);
        continue;
      }
      await attachWs(page.webSocketDebuggerUrl);
      await cdpCall('Runtime.enable');
      await cdpCall('Page.enable');
      if (await evalJs("typeof window.__mountActivityFeedRedactionHarness === 'function'")) return;
      lastError = 'ActivityFeed fixture mount function not available yet';
      ws?.close();
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
    }
    await sleep(300);
  }
  throw new Error(
    `Tool-redaction Electron renderer did not become ready: port=${port ?? 'unavailable'}; ` +
    `spawnError=${childSpawnError ?? 'none'}; exit=${JSON.stringify(childExit)}; ` +
    `lastError=${lastError ?? 'none'}; targets=${JSON.stringify(lastTargets)}; ` +
    `stderr=${childStderr.trim().slice(-2500) || '<empty>'}`,
  );
}

async function launchHarness() {
  fs.mkdirSync(profileDir, { recursive: true });
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'tool-event-redaction-visual-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  const styles = fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-tool-redaction-visual-evidence',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'tool-redaction-evidence.html'));
});
`, 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'tool-redaction-evidence.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Open Bot — safe activity-feed output</title>
<style>${styles}</style>
</head>
<body><main id="root"></main><script src="./bundle.js"></script></body>
</html>
`, 'utf8');

  childSpawnError = null;
  childExit = null;
  childStderr = '';
  child = spawn(ELECTRON, [
    tmpDir,
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
  ], {
    cwd: tmpDir,
    detached: process.platform !== 'win32',
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.once('error', (error) => { childSpawnError = `${error.name}: ${error.message}`; });
  child.once('exit', (code, signal) => { childExit = { code, signal }; });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { childStderr = (childStderr + chunk).slice(-8_000); });
  await connectCdp();
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evalJs(expression, Math.min(10_000, deadline - Date.now()));
      if (last) return last;
    } catch {
      // Retry while React commits the renderer.
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${label}; last value=${JSON.stringify(last)}`);
}

async function captureScreenshots() {
  const revision = process.env.TOOL_REDACTION_VISUAL_EVIDENCE_HEAD_SHA;
  assert.match(revision ?? '', /^[0-9a-f]{40}$/, 'redaction evidence must identify the exact PR head');
  const output = path.join(REPO, 'artifacts', 'ui-acceptance', 'tool-event-redaction');
  fs.mkdirSync(output, { recursive: true });
  const capture = async (width, height, mobile, filename) => {
    await cdpCall('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await evalJs('window.scrollTo(0, 0)');
    const image = await cdpCall('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    assert.ok(image.data, 'Chromium returned screenshot bytes');
    fs.writeFileSync(path.join(output, filename), Buffer.from(image.data, 'base64'));
  };
  const captureComponent = async (index, width, height, mobile, filename) => {
    await cdpCall('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    const focused = await evalJs(`(() => {
      const card = document.querySelectorAll('[data-testid="agui-genui-component"]')[${index}];
      if (!card) return false;
      card.scrollIntoView({ block: 'start' });
      return true;
    })()`);
    assert.equal(focused, true, 'the selected GenUI card exists before capture');
    await sleep(250);
    const image = await cdpCall('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    assert.ok(image.data, 'Chromium returned GenUI screenshot bytes');
    fs.writeFileSync(path.join(output, filename), Buffer.from(image.data, 'base64'));
  };
  try {
    await capture(1440, 900, false, 'tool-event-redaction-desktop-1440x900.png');
    await capture(390, 844, true, 'tool-event-redaction-mobile-390x844.png');
    await captureComponent(0, 1440, 900, false, 'tool-event-redaction-genui-options-desktop-1440x900.png');
    await captureComponent(0, 390, 844, true, 'tool-event-redaction-genui-options-mobile-390x844.png');
    await captureComponent(1, 1440, 900, false, 'tool-event-redaction-genui-form-desktop-1440x900.png');
    await captureComponent(1, 390, 844, true, 'tool-event-redaction-genui-form-mobile-390x844.png');
  } finally {
    await cdpCall('Emulation.clearDeviceMetricsOverride').catch(() => {});
  }
  fs.writeFileSync(path.join(output, 'tool-event-redaction-evidence.json'), JSON.stringify({
    headSha: revision,
    runtime: 'real Electron / Chromium DevTools Protocol',
    component: 'AG-UI ActivityFeed and GenerativeUi',
    scenarios: [
      'activity text',
      'assistant text',
      'tool output preview',
      'structured state payload',
      'GenUI option labels and hints with original submitted value preserved',
      'GenUI form placeholder/default masked while original answer value is preserved',
      'GenUI sensitive select option labels masked while selected original value is preserved',
      'GenUI table cells and answered response payload',
    ],
    screenshots: [
      'tool-event-redaction-desktop-1440x900.png',
      'tool-event-redaction-mobile-390x844.png',
      'tool-event-redaction-genui-options-desktop-1440x900.png',
      'tool-event-redaction-genui-options-mobile-390x844.png',
      'tool-event-redaction-genui-form-desktop-1440x900.png',
      'tool-event-redaction-genui-form-mobile-390x844.png',
    ],
    viewports: [{ width: 1440, height: 900 }, { width: 390, height: 844 }],
  }, null, 2) + '\n');
}
async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  for (const [id, handler] of pending) handler({ error: { message: `CDP teardown (${id})` } });
  pending.clear();
  if (!child) return;
  const process = child;
  child = null;
  const pid = process.pid;
  signalAppProcessTree(process, 'SIGTERM');
  const [leaderExited, groupExited] = await Promise.all([
    waitForExit(process, 5000),
    waitForProcessGroupExit(pid, 5000),
  ]);
  if (!leaderExited || !groupExited) {
    signalAppProcessTree(process, 'SIGKILL');
    const [leaderKilled, groupKilled] = await Promise.all([
      waitForExit(process, 5000),
      waitForProcessGroupExit(pid, 5000),
    ]);
    if (!leaderKilled || !groupKilled) {
      throw new Error(`Electron process tree did not exit; pid=${pid}; groupStillExists=${processGroupExists(pid)}`);
    }
  }
}

test.before(async () => {
  if (!hasDisplay) return;
  await launchHarness();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, `Renderer exceptions: ${pageExceptions.slice(0, 4).join('\n')}`);
});

test('ActivityFeed renders redacted real tool/event content in Electron', {
  skip: !hasDisplay,
  timeout: CDP_DEADLINE_MS,
}, async () => {
  assert.equal(await evalJs('window.__mountActivityFeedRedactionHarness()'), true, 'mounting the production ActivityFeed');
  await waitFor("document.querySelectorAll('li').length === 4 && document.querySelectorAll('[data-testid=\"agui-genui-component\"]').length === 4", 15_000, 'four feed rows and four GenUI cards');

  const text = await evalJs('document.body.textContent');
  for (const secret of [
    'BEARER_RENDERER_LEAK_SECRET',
    'API_KEY_RENDERER_LEAK_SECRET',
    'ARG_KEY_RENDERER_LEAK_SECRET',
    'CLIENT_SECRET_RENDERER_LEAK',
    'SESSION_ID_RENDERER_LEAK',
    'STATE_SESSION_RENDERER_LEAK',
    'STATE_SECRET_KEY_RENDERER_LEAK',
    'GENUI_TITLE_SECRET',
    'GENUI_DESCRIPTION_SECRET',
    'GENUI_OPTION_HINT_SECRET',
    'GENUI_SUBMIT_LABEL_SECRET',
    'GENUI_PLACEHOLDER_SECRET',
    'GENUI_TABLE_SECRET_VALUE_123456',
    'GENUI_RESPONSE_SECRET_123456',
    'GENUI_INTERNAL_OPTION_VALUE_123456',
    'GENUI_FORM_DEFAULT_SECRET_123456',
    'GENUI_SELECT_OPTION_SECRET_123456',
    'GENUI_SELECT_OPTION_SECRET_654321',
  ]) {
    assert.equal(text.includes(secret), false, `renderer must not display ${secret}`);
  }
  assert.ok(text.includes('<redacted>'), 'credential-shaped values are visibly replaced');
  const normalizedText = text.toLowerCase();
  assert.ok(normalizedText.includes('ordinary prose remains visible'), 'non-secret prose remains readable');
  assert.ok(normalizedText.includes('response status 200'), 'non-secret tool output remains readable');
  assert.ok(text.includes('region'), 'non-secret tool argument names remain readable');
  assert.ok(text.includes('eu-west'), 'non-secret structured state remains readable');
  assert.ok(text.includes('Production'), 'non-secret option labels remain readable');
  assert.ok(text.includes('Access token'), 'non-secret form labels remain readable');
  assert.ok(text.includes('Export complete'), 'non-secret message-card copy remains readable');
  assert.ok(text.includes('complete'), 'non-secret response fields remain readable');

  const formInput = await evalJs(`(() => {
    const card = document.querySelectorAll('[data-testid="agui-genui-component"]')[1];
    const input = card?.querySelector('input[type="password"]');
    return input ? { type: input.type, value: input.value, placeholder: input.placeholder } : null;
  })()`);
  assert.deepEqual(formInput, {
    type: 'password',
    value: 'GENUI_FORM_DEFAULT_SECRET_123456',
    placeholder: '<redacted>',
  }, 'secret defaults remain available to the answer flow but are masked in the visible input');

  const selectSnapshot = await evalJs(`(() => {
    const card = document.querySelectorAll('[data-testid="agui-genui-component"]')[1];
    const select = card?.querySelector('select');
    if (!select) return null;
    return {
      selectedValue: select.value,
      options: [...select.options]
        .filter((option) => option.value !== '')
        .map((option) => ({ label: option.textContent, value: option.value })),
    };
  })()`);
  assert.deepEqual(selectSnapshot, {
    selectedValue: 'GENUI_SELECT_OPTION_SECRET_123456',
    options: [
      { label: '<redacted>', value: 'GENUI_SELECT_OPTION_SECRET_123456' },
      { label: '<redacted>', value: 'GENUI_SELECT_OPTION_SECRET_654321' },
    ],
  }, 'the real select masks field-sensitive labels but preserves each opaque option value');

  const selectChange = await evalJs(`(() => {
    const card = document.querySelectorAll('[data-testid="agui-genui-component"]')[1];
    const select = card?.querySelector('select');
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    if (!select || !setter) return null;
    setter.call(select, 'GENUI_SELECT_OPTION_SECRET_654321');
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return { value: select.value, selectedIndex: select.selectedIndex };
  })()`);
  assert.deepEqual(selectChange, {
    value: 'GENUI_SELECT_OPTION_SECRET_654321',
    selectedIndex: 2,
  }, 'the user can choose an opaque value while its visible option label stays redacted');
  await waitFor(`document.querySelectorAll('[data-testid="agui-genui-component"]')[1]?.querySelector('select')?.value === 'GENUI_SELECT_OPTION_SECRET_654321'`,
    5_000, 'React state to retain the selected original opaque value');

  const optionSelected = await evalJs(`(() => {
    const card = document.querySelectorAll('[data-testid="agui-genui-component"]')[0];
    const firstOption = card?.querySelector('button');
    if (!firstOption?.textContent.includes('Production')) return false;
    firstOption.click();
    return true;
  })()`);
  assert.equal(optionSelected, true, 'selecting the readable Production label');
  const optionAnswer = await evalJs(`(() => {
    const card = document.querySelectorAll('[data-testid="agui-genui-component"]')[0];
    const buttons = [...(card?.querySelectorAll('button') ?? [])];
    buttons[buttons.length - 1]?.click();
    return window.__lastGenUiAnswer;
  })()`);
  assert.deepEqual(optionAnswer, {
    componentId: 'redaction-options',
    response: { selected: 'GENUI_INTERNAL_OPTION_VALUE_123456' },
    action: 'submit',
  }, "the option's original non-rendered value is preserved for IPC submission");

  const formAnswer = await evalJs(`(() => {
    const card = document.querySelectorAll('[data-testid="agui-genui-component"]')[1];
    card?.querySelector('button')?.click();
    return window.__lastGenUiAnswer;
  })()`);
  assert.deepEqual(formAnswer, {
    componentId: 'redaction-form',
    response: {
      api_token: 'GENUI_FORM_DEFAULT_SECRET_123456',
      api_key: 'GENUI_SELECT_OPTION_SECRET_654321',
    },
    action: 'submit',
  }, 'the form submits the original value while the renderer masks it');

  await cdpCall('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const mobileOverflow = await evalJs('document.documentElement.scrollWidth > document.documentElement.clientWidth');
  assert.equal(mobileOverflow, false, 'GenUI cards should not overflow horizontally on phone');
  await cdpCall('Emulation.clearDeviceMetricsOverride');

  const horizontalOverflow = await evalJs('document.documentElement.scrollWidth > document.documentElement.clientWidth');
  assert.equal(horizontalOverflow, false, 'desktop feed should not overflow horizontally');
  if (process.env.TOOL_REDACTION_VISUAL_EVIDENCE === '1') await captureScreenshots();
});
