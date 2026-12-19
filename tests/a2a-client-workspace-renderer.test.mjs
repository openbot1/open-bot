import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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
const SCREENSHOT_DIR = path.join(REPO, 'artifacts', 'ui-acceptance');
const hasDisplay = process.platform !== 'linux' || Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-a2a-client-renderer-'));
const userDataDir = path.join(tmpDir, 'user-data');
const bundlePath = path.join(tmpDir, 'bundle.js');

let child = null;
let childSpawnError = null;
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];

function evalJs(expression) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('A2A renderer CDP evaluation timed out: ' + expression.slice(0, 100)));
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
    ws.onerror = () => reject(new Error('A2A renderer CDP websocket failed to open'));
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
  assert.ok(pageUrl, 'A2A harness page did not appear within CDP deadline: ' + (lastError ?? 'no page target'));
  await attachWs(pageUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-a2a-client-renderer-harness',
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
    '<title>A2A client renderer acceptance</title>',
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
    entryPoints: [path.join(REPO, 'tests/fixtures/a2a-client-workspace-harness.tsx')],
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
  const electronArgs = [
    tmpDir,
    '--remote-debugging-port=0',
    '--user-data-dir=' + userDataDir,
  ];
  if (process.platform === 'linux') electronArgs.splice(1, 0, '--no-sandbox');
  childSpawnError = null;
  child = spawn(ELECTRON, electronArgs, {
    cwd: tmpDir,
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.once('error', (error) => { childSpawnError = error; });
  child.stderr.on('data', () => {});
  await connectCdp();
  await waitFor('typeof window.__mountA2aClientWorkspace === "function"', 30_000, 'A2A renderer harness registration');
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

async function captureScreenshot(name, expectedWidth, expectedHeight) {
  const id = nextId++;
  const data = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('A2A renderer screenshot timed out: ' + name));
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
  assert.equal(bytes.readUInt32BE(16), expectedWidth, 'desktop/narrow screenshot width: ' + name);
  assert.equal(bytes.readUInt32BE(20), expectedHeight, 'desktop/narrow screenshot height: ' + name);
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const target = path.join(SCREENSHOT_DIR, name);
  fs.writeFileSync(target, bytes);
  return target;
}

async function setViewport(width, height) {
  const id = nextId++;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('A2A viewport update timed out'));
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

async function click(selector) {
  return evalJs('(() => { const el = document.querySelector(' + JSON.stringify(selector) + '); if (!el || el.disabled) return false; el.click(); return true; })()');
}

async function setInputValue(selector, value) {
  return evalJs('(() => { const el = document.querySelector(' + JSON.stringify(selector) + '); if (!el) return false; const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; setter.call(el, ' + JSON.stringify(value) + '); el.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
}

function getCalls() {
  return evalJs('window.__getA2aClientCalls()');
}

async function mount(scenario) {
  return evalJs('window.__mountA2aClientWorkspace(' + JSON.stringify(scenario) + ')');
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
  const exited = hasExited()
    ? Promise.resolve()
    : new Promise((resolve) => proc.once('exit', resolve));

  if (!hasExited()) {
    proc.kill('SIGTERM');
    const graceful = await Promise.race([
      exited.then(() => true),
      sleep(5_000).then(() => false),
    ]);
    if (!graceful && !hasExited()) {
      proc.kill('SIGKILL');
      await Promise.race([exited, sleep(3_000)]);
    }
  }
  // Electron/Chromium may release profile handles shortly after process exit.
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
      if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(error?.code) || attempt === retries - 1) {
        throw error;
      }
      const waitMs = process.platform === 'win32' ? 250 * (attempt + 1) : 100 * (attempt + 1);
      await sleep(waitMs);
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
    assert.equal(pageExceptions.length, 0, 'A2A renderer must not throw: ' + pageExceptions.slice(0, 3).join('\n'));
  }
});

test('A2A client route renders accessible trust/verification/task/network controls in Electron', { skip: !hasDisplay }, async () => {
  assert.equal(await mount('ready'), true);
  await waitFor('document.querySelector(".a2a-client-agent") !== null', 10_000, 'trusted agent card');
  const trustedDate = await evalJs('(() => { const text = document.querySelector(".a2a-client-agent__trusted")?.textContent ?? ""; const expected = new Date("2026-12-18T10:00:00.000Z").toLocaleString(document.documentElement.lang); return { text, expected, lang: document.documentElement.lang }; })()');
  assert.equal(trustedDate.lang, 'vi', 'renderer harness must use the Vietnamese UI locale');
  assert.ok(trustedDate.text.includes(trustedDate.expected), 'trusted-agent timestamp must use the active UI locale');

  const englishLocale = await evalJs('window.__setA2aLocale("en")');
  assert.equal(englishLocale, 'en');
  await waitFor(
    'document.querySelector(".a2a-client-agent__trusted")?.textContent?.includes(new Date("2026-12-18T10:00:00.000Z").toLocaleString("en"))',
    5_000,
    'trusted-agent timestamp after changing the active UI locale to English',
  );
  const englishExpected = await evalJs('new Date("2026-12-18T10:00:00.000Z").toLocaleString("en")');
  assert.notEqual(englishExpected, trustedDate.expected, 'fixture date must distinguish Vietnamese and English formatting');
  const vietnameseLocale = await evalJs('window.__setA2aLocale("vi")');
  assert.equal(vietnameseLocale, 'vi');
  await waitFor(
    'document.querySelector(".a2a-client-agent__trusted")?.textContent?.includes(new Date("2026-12-18T10:00:00.000Z").toLocaleString("vi"))',
    5_000,
    'trusted-agent timestamp after switching back to Vietnamese',
  );
  await waitFor('document.querySelector(".a2a-network-settings__check input") !== null', 10_000, 'network policy controls');
  await setViewport(1280, 850);
  await sleep(300);
  await captureScreenshot('a2a-client-workspace-desktop.png', 1280, 850);
  await setViewport(420, 900);
  await sleep(300);
  await captureScreenshot('a2a-client-workspace-narrow.png', 420, 900);
  await setViewport(1280, 850);
  await sleep(200);

  const labels = await evalJs('(() => { const url = document.querySelector("input[autocomplete=url]"); const token = document.querySelector("input[type=password]"); const network = document.querySelector(".a2a-network-settings input[type=checkbox]"); return { urlLabel: url?.labels?.length ?? 0, tokenLabel: token?.labels?.length ?? 0, networkLabel: network?.labels?.length ?? 0 }; })()');
  assert.deepEqual(labels, { urlLabel: 1, tokenLabel: 1, networkLabel: 1 });

  assert.equal(await setInputValue('input[autocomplete=url]', 'http://127.0.0.1:9001/'), true);
  assert.equal(await setInputValue('input[type=password]', 'ephemeral-test-token'), true);
  assert.equal(await click('.a2a-client-trust .a2a-client-button--primary'), true);
  await waitFor('window.__getA2aClientCalls().some((call) => call.method === "addTrustedA2aAgent")', 5_000, 'user-initiated trust action');
  const addCall = (await getCalls()).find((call) => call.method === 'addTrustedA2aAgent');
  assert.equal(addCall.baseUrl, 'http://127.0.0.1:9001/');
  assert.equal(addCall.token, 'ephemeral-test-token');

  assert.equal(await click('.a2a-client-agent__actions button:nth-child(2)'), true);
  await waitFor('document.querySelector(".a2a-client-verification") !== null', 5_000, 'Agent Card verification');
  assert.ok((await evalJs('document.querySelector(".a2a-client-verification").textContent')).trim().length > 0);
  await setViewport(1280, 850);
  await evalJs('document.querySelector(".a2a-client-verification")?.scrollIntoView({ block: "center" })');
  await sleep(200);
  await captureScreenshot('a2a-client-verified-agent-desktop.png', 1280, 850);

  await evalJs('window.__failNextA2aVerification()');
  assert.equal(await click('.a2a-client-agent__actions button:nth-child(2)'), true);
  await waitFor(
    'window.__getA2aClientCalls().filter((call) => call.method === "verifyA2aCard").length === 2 && document.querySelector("[role=alert]") !== null',
    5_000,
    'failed Agent Card re-verification',
  );
  assert.equal(
    await evalJs('document.querySelector(".a2a-client-verification") === null'),
    true,
    'failed re-verification must not leave an earlier verified result visible',
  );
  const verificationError = await evalJs('document.querySelector("[role=alert]")?.textContent ?? ""');
  assert.ok(verificationError.length > 0);
  assert.ok(!verificationError.includes('PRIVATE'));

  assert.equal(await click('.a2a-client-agent__actions button:nth-child(2)'), true);
  await waitFor('document.querySelector(".a2a-client-verification") !== null', 5_000, 'Agent Card verification after retry');

  assert.equal(await click('.a2a-client-agent__actions button:nth-child(1)'), true);
  await waitFor('document.querySelector(".a2a-client-trial") !== null', 5_000, 'trial task composer');
  assert.equal(await setInputValue('.a2a-client-trial input', 'Summarize this test paragraph.'), true);
  assert.equal(await click('.a2a-client-trial .a2a-client-button--primary'), true);
  await waitFor('document.querySelector(".a2a-client-task-result") !== null', 5_000, 'trial task result');
  await evalJs('window.__a2aClipboardWrites = []; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value) => { window.__a2aClipboardWrites.push(value); } } }); document.execCommand = () => false;');
  assert.equal(await click('[data-testid="a2a-copy-task-result"]'), true);
  await waitFor(
    'document.querySelector("[data-testid=a2a-copy-task-result-status]")?.textContent?.trim() === "Đã sao chép vào khay nhớ tạm."',
    5_000,
    'successful A2A task-result copy announcement',
  );
  assert.deepEqual(
    await evalJs('window.__a2aClipboardWrites'),
    ['Deterministic A2A test response.'],
    'copy action must copy exactly the task response displayed to the user',
  );

  await setViewport(1280, 850);
  await evalJs('document.querySelector(".a2a-client-task-result")?.scrollIntoView({ block: "center" })');
  await sleep(200);
  await captureScreenshot('a2a-client-task-result-copied-desktop.png', 1280, 850);

  const fallbackFocusBefore = await evalJs('(() => { window.__a2aExecCommandCalls = 0; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("clipboard permission denied"); } } }); document.execCommand = () => { window.__a2aExecCommandCalls += 1; return true; }; const button = document.querySelector("[data-testid=a2a-copy-task-result]"); button.focus(); button.click(); return document.activeElement === button; })()');
  assert.equal(fallbackFocusBefore, true, 'copy control should own focus before the fallback starts');
  await waitFor(
    'document.querySelector("[data-testid=a2a-copy-task-result-status]")?.textContent?.trim() === "Đã sao chép vào khay nhớ tạm."',
    5_000,
    'successful selection-based clipboard fallback announcement',
  );
  assert.equal(
    await evalJs('window.__a2aExecCommandCalls'),
    1,
    'clipboard API rejection should invoke the selection-based copy fallback exactly once',
  );
  assert.equal(
    await evalJs('document.activeElement === document.querySelector("[data-testid=a2a-copy-task-result]")'),
    true,
    'selection fallback should restore keyboard focus to the copy control',
  );

  await evalJs('Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("clipboard permission denied"); } } }); document.execCommand = () => false;');
  assert.equal(await click('[data-testid="a2a-copy-task-result"]'), true);
  await waitFor(
    'document.querySelector("[data-testid=a2a-copy-task-result-status]")?.textContent?.trim() === "Không sao chép được kết quả."',
    5_000,
    'honest A2A task-result copy failure announcement',
  );

  await setViewport(1280, 850);
  await evalJs('document.querySelector(".a2a-client-task-result")?.scrollIntoView({ block: "center" })');
  await sleep(200);
  await captureScreenshot('a2a-client-task-result-desktop.png', 1280, 850);
  const calls = await getCalls();
  const sendCall = calls.find((call) => call.method === 'sendToTrustedA2aAgent');
  assert.equal(sendCall.baseUrl, 'http://127.0.0.1:9001/');
  assert.equal(sendCall.message, 'Summarize this test paragraph.');

  const networkChecks = await evalJs('Array.from(document.querySelectorAll(".a2a-network-settings__check input")).length');
  assert.equal(networkChecks, 1);
  assert.equal(await click('.a2a-network-settings__check input'), true);
  await waitFor('document.querySelector(".a2a-network-settings__warning") !== null', 5_000, 'external-network warning');
  await setViewport(1280, 850);
  await evalJs('document.querySelector(".a2a-network-settings__warning")?.scrollIntoView({ block: "center" })');
  await sleep(200);
  await captureScreenshot('a2a-client-external-warning-desktop.png', 1280, 850);
  const blockedBeforeAck = await evalJs('document.querySelector(".a2a-network-settings .a2a-client-button--primary").disabled');
  assert.equal(blockedBeforeAck, true, 'external A2A must not save before separate acknowledgement');
  assert.equal(await click('.a2a-network-settings__warning input[type=checkbox]'), true);
  const enabledAfterAck = await evalJs('!document.querySelector(".a2a-network-settings .a2a-client-button--primary").disabled');
  assert.equal(enabledAfterAck, true);
  assert.equal(await click('.a2a-network-settings .a2a-client-button--primary'), true);
  await waitFor('window.__getA2aClientCalls().some((call) => call.method === "setA2aNetworkPolicy")', 5_000, 'network policy save');
  const saveCall = (await getCalls()).find((call) => call.method === 'setA2aNetworkPolicy');
  assert.equal(saveCall.allowExternal, true);
  assert.equal(saveCall.warningAcknowledged, true);

  assert.equal(await click('.a2a-client-agent__actions button:nth-child(3)'), true);
  await waitFor('document.querySelector("[data-testid=confirm-modal]") !== null', 5_000, 'untrust confirmation');
  assert.equal(await click('[data-testid=confirm-modal-confirm]'), true);
  await waitFor('window.__getA2aClientCalls().some((call) => call.method === "removeTrustedA2aAgent")', 5_000, 'user-confirmed untrust');
  await waitFor('document.querySelector(".a2a-client-agent") === null', 5_000, 'agent removal from the trusted list');

  assert.equal(await setInputValue('input[autocomplete=url]', 'http://127.0.0.1:9001/'), true);
  assert.equal(await click('.a2a-client-trust .a2a-client-button--primary'), true);
  await waitFor('document.querySelector(".a2a-client-agent") !== null', 5_000, 're-added trusted agent');
  assert.equal(
    await evalJs('document.querySelector(".a2a-client-verification") === null'),
    true,
    're-added agent must not inherit a previous verification result',
  );
});

test('A2A trusted-agent load errors are sanitized and retry restores the list', { skip: !hasDisplay }, async () => {
  assert.equal(await mount('retry'), true);
  await waitFor('document.querySelector("[data-testid=a2a-retry]") !== null', 5_000, 'load failure retry');
  const errorText = await evalJs('document.querySelector("[role=alert]")?.textContent ?? ""');
  assert.ok(errorText.length > 0);
  assert.ok(!errorText.includes('PRIVATE'));
  assert.ok(!errorText.includes('/home/runner'));
  assert.equal(await click('[data-testid=a2a-retry]'), true);
  await waitFor('document.querySelector(".a2a-client-agent") !== null', 5_000, 'trusted-agent list after retry');
  const listCalls = (await getCalls()).filter((call) => call.method === 'listTrustedA2aAgents');
  assert.equal(listCalls.length, 2);
});


test('A2A task-result copy labels are localized in every supported desktop locale', () => {
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const messages = JSON.parse(fs.readFileSync(
      path.join(REPO, 'apps/desktop/src/renderer/i18n/locales', locale + '.json'),
      'utf8',
    ));
    for (const key of ['a2a.copyResult', 'a2a.copiedResult', 'a2a.copyFailed']) {
      assert.equal(typeof messages[key], 'string', locale + ' ' + key);
      assert.ok(messages[key].length > 0, locale + ' ' + key + ' must not be empty');
    }
  }
});
