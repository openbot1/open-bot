import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';
import { readDevToolsPort } from './cdp-active-port.mjs';
import { createCdpHarness, isEvalBusy } from './cdp-wait.mjs';
import { signalAppProcessTree, waitForExit, waitForProcessGroupExit } from './process-tree.mjs';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const hasDisplay = Boolean(process.env.DISPLAY);
const outputDir = path.join(REPO, 'artifacts', 'ui-acceptance', 'chat-code-block');
const profileRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-code-block-'));
const profileDir = path.join(profileRoot, 'profile');
const bundlePath = path.join(profileRoot, 'bundle.js');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let child = null;
let childExit = null;
let childSpawnError = null;
let childStderr = '';
let ws = null;
let cdp = null;
const pageExceptions = [];

async function evalJs(expression) {
  assert.ok(cdp, 'CDP must be connected before evaluating renderer state');
  return cdp.evalJsStrict(expression, 10_000);
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await cdp.evalJs(expression, Math.min(5_000, deadline - Date.now()));
      if (!isEvalBusy(last) && last) return last;
    } catch {
      // Retry while Chromium commits the real React renderer.
    }
    await sleep(200);
  }
  throw new Error('Timed out waiting for ' + label + '; last value: ' + String(last));
}

async function attachCdp() {
  const portDeadline = Date.now() + CDP_DEADLINE_MS;
  let port = null;
  while (Date.now() < portDeadline) {
    if (childSpawnError || childExit) break;
    port = readDevToolsPort(profileDir);
    if (port !== null) break;
    await sleep(250);
  }
  assert.ok(port, 'Electron DevToolsActivePort did not appear');

  const pageDeadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  while (Date.now() < pageDeadline) {
    try {
      const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      const page = targets.find((target) => target.type === 'page' && target.url.includes('code-block-evidence.html'));
      if (page) {
        pageUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // Chromium can publish its port before the Electron page target exists.
    }
    await sleep(250);
  }
  assert.ok(pageUrl, 'Electron code-block evidence page did not appear');

  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('Code-block CDP websocket failed')), { once: true });
  });
  cdp = createCdpHarness((message) => ws.send(message), { evaluateTimeoutMs: 10_000 });
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1200));
      return;
    }
    cdp.handleMessage(message);
  });
  await cdp.cdpCall('Runtime.enable');
  await cdp.cdpCall('Page.enable');
  await cdp.cdpCall('Accessibility.enable');
  await cdp.waitFor('document.getElementById("root")?.children.length > 0', 20_000, 'React fixture root');
}

async function launchElectron() {
  assert.ok(fs.existsSync(ELECTRON), 'Electron binary is missing: ' + ELECTRON);
  fs.mkdirSync(profileDir, { recursive: true });
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'chat-code-block-keyboard-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'chrome130',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });

  const css = fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
  fs.writeFileSync(path.join(profileRoot, 'package.json'), JSON.stringify({
    name: 'open-bot-chat-code-block-evidence',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(profileRoot, 'main.js'), [
    "const { app, BrowserWindow } = require('electron');",
    "const path = require('node:path');",
    "app.whenReady().then(() => {",
    "  const win = new BrowserWindow({ width: 1440, height: 900, webPreferences: { contextIsolation: true, nodeIntegration: false } });",
    "  win.loadFile(path.join(__dirname, 'code-block-evidence.html'));",
    "});",
    '',
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(profileRoot, 'code-block-evidence.html'), [
    '<!doctype html>',
    '<html lang="vi"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Open Bot — code block keyboard evidence</title>',
    '<style>html,body,#root{width:100%;min-height:100%;margin:0} body{overflow-x:hidden}</style>',
    '<style>' + css + '</style></head>',
    '<body><div id="root"></div><script src="./bundle.js"></script></body></html>',
    '',
  ].join('\n'), 'utf8');

  childSpawnError = null;
  childExit = null;
  childStderr = '';
  child = spawn(ELECTRON, [
    profileRoot,
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profileDir,
  ], {
    cwd: profileRoot,
    detached: process.platform !== 'win32',
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.once('error', (error) => { childSpawnError = error.name + ': ' + error.message; });
  child.once('exit', (code, signal) => { childExit = { code, signal }; });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { childStderr = (childStderr + chunk).slice(-6000); });
  await attachCdp();
}

async function pressTab(shift = false) {
  const modifiers = shift ? 8 : 0;
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'Tab', code: 'Tab',
    windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9, modifiers,
  });
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'Tab', code: 'Tab',
    windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9, modifiers,
  });
}

async function pressArrowRight() {
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight',
    windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39,
  });
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight',
    windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39,
  });
}

async function capture(name) {
  if (process.env.UI_VISUAL_EVIDENCE !== '1') return;
  const screenshot = await cdp.cdpCall('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
    fromSurface: true,
  });
  assert.ok(screenshot?.data, 'Chromium returned screenshot bytes for ' + name);
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, name), Buffer.from(screenshot.data, 'base64'));
}

async function quitElectron() {
  if (ws) {
    try { ws.close(); } catch { /* already closed */ }
    ws = null;
  }
  cdp?.clearPending();
  cdp = null;
  if (!child) return;

  const proc = child;
  child = null;
  const pid = proc.pid;
  if (!pid) return;

  signalAppProcessTree(proc, 'SIGTERM');
  const [leaderExited, groupExited] = await Promise.all([
    waitForExit(proc, 5_000),
    waitForProcessGroupExit(pid, 5_000),
  ]);
  if (!leaderExited || !groupExited) {
    signalAppProcessTree(proc, 'SIGKILL');
    const [leaderKilled, groupKilled] = await Promise.all([
      waitForExit(proc, 5_000),
      waitForProcessGroupExit(pid, 5_000),
    ]);
    if (!leaderKilled || !groupKilled) {
      throw new Error('Electron process tree did not exit; pid=' + pid);
    }
  }
}

test.before(async () => {
  if (hasDisplay) await launchElectron();
});

test.after(async () => {
  let cleanupError = null;
  try {
    await quitElectron();
  } catch (error) {
    cleanupError = error;
  } finally {
    fs.rmSync(profileRoot, { recursive: true, force: true });
  }
  assert.equal(pageExceptions.length, 0, 'Electron renderer exceptions: ' + pageExceptions.slice(0, 5).join('\n'));
  if (cleanupError) throw cleanupError;
});

test('real Electron code block is keyboard-scrollable and exposed as a named region', { skip: !hasDisplay }, async () => {
  await waitFor("document.querySelectorAll('pre[data-testid]').length === 1", 15_000, 'real Markdown code region');
  await cdp.cdpCall('Page.bringToFront');
  await waitFor('document.hasFocus()', 5_000, 'Electron page focus');

  const initial = await evalJs("(() => {"
    + "const pre = document.querySelector('pre[data-testid]');"
    + "const button = document.querySelector('button[data-testid=before-code]');"
    + "return { pre: !!pre, role: pre?.getAttribute('role') ?? '', label: pre?.getAttribute('aria-label') ?? '',"
    + "tabIndex: pre?.tabIndex ?? -1, scrollWidth: pre?.scrollWidth ?? 0, clientWidth: pre?.clientWidth ?? 0,"
    + "button: !!button }; })()");
  assert.equal(initial.pre, true, 'production Markdown component renders the code region');
  assert.equal(initial.role, 'region');
  assert.equal(initial.label, 'Khối mã có thể cuộn');
  assert.equal(initial.tabIndex, 0, 'the code region is in the natural Tab order');
  assert.ok(initial.button, 'a real focusable control precedes the code region');
  assert.ok(initial.scrollWidth > initial.clientWidth, 'long fenced code exposes horizontal overflow instead of wrapping away the scroll region');

  assert.equal(await evalJs("(() => { const button = document.querySelector('button[data-testid=before-code]'); button.focus(); return document.activeElement === button; })()"),
    true, 'focus the real control immediately before the code region');
  await pressTab(false);
  await waitFor("document.activeElement?.matches('pre[data-testid]') === true", 3_000, 'Tab to the code scroll region');
  const focused = await evalJs("(() => { const pre = document.activeElement; const style = getComputedStyle(pre); return { focusVisible: pre.matches(':focus-visible'),"
    + "outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth, outlineOffset: style.outlineOffset }; })()");
  assert.equal(focused.focusVisible, true, 'keyboard navigation exposes :focus-visible');
  assert.equal(focused.outlineStyle, 'solid', 'code region has a visible focus ring');
  assert.equal(focused.outlineWidth, '2px');
  assert.equal(focused.outlineOffset, '-3px', 'the inset code ring wins the app-wide [tabindex] focus cascade');
  const horizontalScrollBefore = await evalJs('document.activeElement.scrollLeft');
  await pressArrowRight();
  await waitFor('document.activeElement?.scrollLeft > 0', 3_000, 'ArrowRight to scroll the focused code region horizontally');
  const horizontalScrollAfter = await evalJs('document.activeElement.scrollLeft');
  assert.ok(horizontalScrollAfter > horizontalScrollBefore, 'ArrowRight moves the real code region horizontally');
  await capture('code-block-keyboard-desktop-1440x900.png');

  const ax = await cdp.cdpCall('Accessibility.getFullAXTree');
  const axRegion = (ax.nodes || []).find((node) =>
    node.role?.value === 'region' && node.name?.value === 'Khối mã có thể cuộn');
  assert.ok(axRegion, 'Chromium accessibility tree exposes the localized named code region');

  await pressTab(true);
  await waitFor("document.activeElement?.dataset.testid === 'before-code'", 3_000, 'Shift+Tab back to the preceding control');
  await pressTab(false);
  await waitFor("document.activeElement?.matches('pre[data-testid]') === true", 3_000, 'Tab returns to the code region');

  await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: false,
  });
  await sleep(250);
  // Viewport emulation can drop Chromium's active element. Re-establish
  // keyboard focus through the real Tab sequence before checking forced colors.
  await evalJs("document.querySelector('button[data-testid=before-code]')?.focus(); true");
  await pressTab(false);
  await waitFor("document.activeElement?.matches('pre[data-testid]') === true && document.activeElement.matches(':focus-visible')", 3_000, 'keyboard focus to survive the viewport change');
  await capture('code-block-keyboard-phone-390x844.png');

  // Viewport emulation and screenshot capture may blur the active node.
  // Re-enter the code region through the real keyboard order before checking
  // its forced-colors focus ring; do not inspect the body's default outline.
  await evalJs("document.querySelector('button[data-testid=before-code]').focus(); true");
  await pressTab(false);
  await waitFor("document.activeElement?.matches('pre[data-testid]') === true", 3_000, 'keyboard focus restored to the code region after viewport capture');

  await cdp.cdpCall('Emulation.setEmulatedMedia', {
    features: [{ name: 'forced-colors', value: 'active' }],
  });
  const forced = await evalJs("(() => ({ active: matchMedia('(forced-colors: active)').matches,"
    + "outlineStyle: getComputedStyle(document.activeElement).outlineStyle,"
    + "outlineWidth: getComputedStyle(document.activeElement).outlineWidth,"
    + "outlineColor: getComputedStyle(document.activeElement).outlineColor }))()");
  assert.equal(forced.active, true, 'Chromium emulates the forced-colors accessibility preference');
  assert.equal(forced.outlineStyle, 'solid');
  assert.equal(forced.outlineWidth, '2px');
  assert.ok(forced.outlineColor && forced.outlineColor !== 'rgba(0, 0, 0, 0)', 'forced-colors keeps a visible system focus color');

  await cdp.cdpCall('Emulation.setEmulatedMedia', { features: [] });
  const manifest = {
    headSha: process.env.CHAT_CODE_BLOCK_EVIDENCE_HEAD_SHA || 'local-unpinned',
    runtime: 'real Electron / Chromium DevTools Protocol',
    locale: 'vi',
    accessibleName: initial.label,
    keyboard: ['Tab enters the named code region', 'ArrowRight scrolls the focused code region', 'Shift+Tab returns to the previous control', 'Tab re-enters the code region'],
    horizontalOverflow: { scrollWidth: initial.scrollWidth, clientWidth: initial.clientWidth, scrollLeftBefore: horizontalScrollBefore, scrollLeftAfter: horizontalScrollAfter },
    focusRing: focused,
    accessibilityRole: axRegion.role.value,
    accessibilityName: axRegion.name.value,
    forcedColors: forced,
    viewports: ['1440x900', '390x844'],
  };
  if (process.env.UI_VISUAL_EVIDENCE === '1') {
    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(path.join(outputDir, 'chat-code-block-evidence.json'), JSON.stringify(manifest, null, 2) + '\n');
  }
  assert.equal(manifest.headSha, process.env.CHAT_CODE_BLOCK_EVIDENCE_HEAD_SHA || 'local-unpinned');
});
