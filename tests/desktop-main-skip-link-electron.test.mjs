import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';
import { readDevToolsPort } from './cdp-active-port.mjs';
import { createCdpHarness, isEvalBusy } from './cdp-wait.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const APP_DIR = path.join(REPO, 'apps', 'desktop');
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const profileRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-skip-link-'));
const userDataDir = path.join(profileRoot, 'profile');
const xdgDir = path.join(profileRoot, 'xdg');
fs.mkdirSync(userDataDir, { recursive: true });
fs.mkdirSync(xdgDir, { recursive: true });

let child = null;
let ws = null;
let cdp = null;
const pageExceptions = [];

async function evalJs(expression) {
  assert.ok(cdp, 'CDP must be connected before evaluation');
  return cdp.evalJsStrict(expression, 15_000);
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await cdp.evalJs(expression);
      if (!isEvalBusy(last) && last) return last;
    } catch {
      // React may still be mounting or applying the focus update.
    }
    await sleep(200);
  }
  throw new Error('timed out waiting for ' + label + '; last value: ' + String(last));
}

async function attachCdp() {
  const portDeadline = Date.now() + CDP_DEADLINE_MS;
  let port = null;
  while (Date.now() < portDeadline) {
    port = readDevToolsPort(userDataDir);
    if (port !== null) break;
    await sleep(200);
  }
  assert.ok(port, 'Electron did not publish DevToolsActivePort');

  const pageDeadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  while (Date.now() < pageDeadline) {
    try {
      const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      const page = targets.find((target) => target.type === 'page' && target.url.includes('index.html'));
      if (page) { pageUrl = page.webSocketDebuggerUrl; break; }
    } catch {
      // Chromium can publish its debugging port before the renderer target.
    }
    await sleep(200);
  }
  assert.ok(pageUrl, 'Electron index.html page target did not appear');

  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('skip-link CDP websocket failed')), { once: true });
  });
  cdp = createCdpHarness((message) => ws.send(message), { evaluateTimeoutMs: 15_000 });
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1_000));
      return;
    }
    cdp.handleMessage(message);
  });
  await cdp.cdpCall('Runtime.enable', {}, 15_000);
  await cdp.waitFor('document.getElementById("root")?.children.length > 0', 30_000, 'React root to mount');
}

async function launchApp() {
  assert.ok(fs.existsSync(ELECTRON), 'Electron binary missing at ' + ELECTRON);
  child = spawn(ELECTRON, ['.', '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + userDataDir], {
    cwd: APP_DIR,
    env: { ...process.env, XDG_CONFIG_HOME: xdgDir, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => {});
  await attachCdp();
}

async function pressKey(key, code, virtualKeyCode) {
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key,
    code,
    windowsVirtualKeyCode: virtualKeyCode,
    nativeVirtualKeyCode: virtualKeyCode,
  });
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode: virtualKeyCode,
    nativeVirtualKeyCode: virtualKeyCode,
  });
}

async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  cdp?.clearPending();
  cdp = null;
  if (!child) return;
  const proc = child;
  child = null;
  if (proc.exitCode !== null || proc.signalCode !== null) return;
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  proc.kill('SIGTERM');
  const didExit = await Promise.race([exited.then(() => true), sleep(5_000).then(() => false)]);
  if (!didExit && proc.exitCode === null && proc.signalCode === null) {
    proc.kill('SIGKILL');
    await Promise.race([exited, sleep(2_000)]);
  }
}

test.before(async () => {
  if (hasDisplay) await launchApp();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(profileRoot, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, 'renderer exceptions: ' + pageExceptions.slice(0, 3).join('\\n'));
});

test('real Electron Tab reveals the desktop skip link and Enter focuses the active workspace', {
  skip: !hasDisplay,
}, async () => {
  await waitFor(
    '!!document.querySelector(".app-shell .skip-link") && !!document.getElementById("main-content")',
    45_000,
    'desktop skip link and route-content target',
  );

  const initial = await evalJs('(() => {'
    + 'const link=document.querySelector(".skip-link");'
    + 'const target=document.getElementById("main-content");'
    + 'const root=document.querySelector(".app-shell");'
    + 'return {linkBeforeSidebar:link.compareDocumentPosition(document.querySelector(".app-shell > .sidebar")) & Node.DOCUMENT_POSITION_FOLLOWING ? false : true,'
    + 'href:link.getAttribute("href"),targetId:target.id,targetTabIndex:target.tabIndex,'
    + 'linkTop:link.getBoundingClientRect().top,rootPresent:!!root};'
    + '})()');
  assert.equal(initial.href, '#main-content');
  assert.equal(initial.targetId, 'main-content');
  assert.equal(initial.targetTabIndex, -1);
  assert.equal(initial.rootPresent, true);
  assert.ok(initial.linkTop < 0, 'skip link starts visually off-canvas until keyboard focus');

  await evalJs('document.body.setAttribute("tabindex","-1"); document.body.focus();');
  await pressKey('Tab', 'Tab', 9);
  await waitFor('document.activeElement?.matches(".skip-link") === true', 5_000, 'Tab to focus the skip link');
  const focused = await evalJs('(() => {'
    + 'const link=document.querySelector(".skip-link");'
    + 'const rect=link.getBoundingClientRect();'
    + 'return {active:document.activeElement===link,top:rect.top,bottom:rect.bottom,'
    + 'styleTop:getComputedStyle(link).top,outline:getComputedStyle(link).outlineStyle};'
    + '})()');
  assert.equal(focused.active, true);
  assert.ok(focused.top >= 0 && focused.bottom <= window.innerHeight,
    'focused skip link is visible in the viewport: ' + JSON.stringify(focused));
  assert.equal(focused.styleTop, '12px');
  assert.equal(focused.outline, 'solid');

  await pressKey('Enter', 'Enter', 13);
  await waitFor('document.activeElement?.id === "main-content"', 5_000, 'Enter to move focus to the active workspace');
  const activated = await evalJs('(() => ({'
    + 'activeId:document.activeElement?.id||"",'
    + 'hash:window.location.hash,'
    + 'targetConnected:document.getElementById("main-content")?.isConnected===true,'
    + 'sidebarConnected:!!document.querySelector(".app-shell > .sidebar")'
    + ' }))()');
  assert.equal(activated.activeId, 'main-content');
  assert.equal(activated.hash, '#main-content');
  assert.equal(activated.targetConnected, true);
  assert.equal(activated.sidebarConnected, true, 'skipping content does not remove or alter Sidebar');
});
