/**
 * Renderer test for v0.79c — collapsed sidebar is an icon rail (UI
 * parity §7, responsive): bot names are visible when expanded and
 * hidden (display:none) when collapsed, while the avatar stays a
 * working select button in collapsed mode.
 *
 * Mounts the real Sidebar in a REAL Electron renderer (Chromium)
 * under xvfb (see tests/fixtures/sidebar-collapse-v079-harness.tsx).
 *
 * Fails on any uncaught renderer exception.
 * Skips when there is no DISPLAY — same convention as the other
 * smoke tests.
 *
 * Run: xvfb-run -a node --test tests/sidebar-collapse-v079-renderer.test.mjs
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
const CDP_PORT = 9690 + (process.pid % 150);
const JS_TIMEOUT_MS = 15000;

const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-sidebar-collapse-v079-'));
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
      reject(new Error(`CDP evaluate timed out after ${JS_TIMEOUT_MS}ms: ${expression.slice(0, 120)}`));
    }, JS_TIMEOUT_MS);
    pending.set(id, (m) => {
      clearTimeout(timer);
      if (m.error) return reject(new Error(`CDP ${m.error.message ?? JSON.stringify(m.error)}`));
      const details = m.result?.exceptionDetails;
      if (details) return reject(new Error(`evaluate threw: ${JSON.stringify(details).slice(0, 500)}`));
      resolve(m.result?.result?.value);
    });
    ws.send(JSON.stringify({
      id,
      method: 'Runtime.evaluate',
      params: { expression, awaitPromise: true, returnByValue: true },
    }));
  });
}

function sendCdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP command timed out: ${method}`));
    }, JS_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP ${method} failed: ${message.error.message ?? JSON.stringify(message.error)}`));
      resolve(message.result ?? {});
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function insertText(text) {
  await sendCdp('Input.insertText', { text });
}

async function ensureXFocus({ attempts = 5, settleMs = 300 } = {}) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      await sendCdp('Page.bringToFront');
    } catch {
      // A missing or inactive page is caught by the hasFocus check below.
    }
    await sleep(settleMs);
    if (await evalJs('document.hasFocus()')) return true;
  }
  return false;
}

function dispatchKeyEvent(type, key, code, keyCode, text) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP keyboard event timed out: ${type} ${code}`));
    }, JS_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) {
        reject(new Error(`CDP keyboard event failed: ${message.error.message ?? JSON.stringify(message.error)}`));
        return;
      }
      resolve();
    });
    ws.send(JSON.stringify({
      id,
      method: 'Input.dispatchKeyEvent',
      params: {
        type,
        key,
        code,
        windowsVirtualKeyCode: keyCode,
        nativeVirtualKeyCode: keyCode,
        ...(text === undefined ? {} : { text, unmodifiedText: text }),
      },
    }));
  });
}

async function pressKey(key, code, keyCode) {
  // Match Chromium/Puppeteer's CDP convention: printable keys carry their
  // layout-produced text; non-printing keys use rawKeyDown.
  const text = key === 'Enter' ? '\r' : key === ' ' ? ' ' : undefined;
  await dispatchKeyEvent(text ? 'keyDown' : 'rawKeyDown', key, code, keyCode, text);
  await dispatchKeyEvent('keyUp', key, code, keyCode);
}

function attachWs(pageUrl) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(pageUrl);
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP websocket failed to open'));
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') {
        pageExceptions.push(JSON.stringify(m.params?.exceptionDetails ?? m).slice(0, 1000));
        return;
      }
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m);
        pending.delete(m.id);
      }
    };
  });
}

async function connectCdp() {
  // v0.85: 60s, not 30s — a cold Electron under full-suite load
  // can miss 30s before it serves /json/list (see tests/cdp-deadline.mjs).
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  while (Date.now() < deadline) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      const main = list.find((t) => t.type === 'page' && t.url.includes('harness.html'));
      if (main) { pageUrl = main.webSocketDebuggerUrl; break; }
    } catch {
      // DevTools not up yet.
    }
    await sleep(500);
  }
  assert.ok(pageUrl, `CDP page target (harness.html) did not appear in ${CDP_DEADLINE_MS / 1000}s`);
  await attachWs(pageUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
  const mountDeadline = Date.now() + 30_000;
  while (Date.now() < mountDeadline) {
    const ok = await evalJs(`typeof window.__mountSidebar === 'function'`);
    if (ok) return;
    await sleep(500);
  }
  throw new Error('harness did not expose __mountSidebar within 30s');
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-v079c-harness', private: true, version: '0.0.0', main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1000, height: 750,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'harness.html'));
});
`, 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), `<!doctype html>
<meta charset="utf-8">
<title>Sidebar v0.79c harness</title>
<link rel="stylesheet" href="./styles.css">
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');
  // The collapsed rail is pure CSS — the harness must load the real
  // stylesheet, otherwise getComputedStyle sees no `.collapsed` rules.
  fs.copyFileSync(
    path.join(REPO, 'apps/desktop/src/renderer/styles.css'),
    path.join(tmpDir, 'styles.css'),
  );
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'sidebar-collapse-v079-harness.tsx')],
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

async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  pending.clear();
  if (!child) return;
  const proc = child;
  child = null;
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  proc.kill('SIGTERM');
  await Promise.race([exited, sleep(5000).then(() => proc.kill('SIGKILL'))]);
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evalJs(expression);
      if (last) return last;
    } catch {
      // Page busy / reloading — keep polling.
    }
    await sleep(300);
  }
  throw new Error(`timed out waiting for: ${label} (last value: ${JSON.stringify(last)})`);
}

const bodyHas = (text) => `document.body.textContent.includes(${JSON.stringify(text)})`;
// Visibility of a bot name: the `.name` span is display:none in the
// collapsed rail (CSS), visible when expanded.
const nameVisible = (botName) => `(() => { const els = [...document.querySelectorAll('.bot-item .name')].filter((e) => e.textContent.includes(${JSON.stringify(botName)})); if (els.length === 0) return 'missing'; return getComputedStyle(els[0]).display !== 'none' ? 'visible' : 'hidden'; })()`;
const collapseToggleState = `(() => { const button = document.querySelector('[data-testid="sidebar-collapse-toggle"]'); if (!button) return null; return { expanded: button.getAttribute('aria-expanded'), label: button.getAttribute('aria-label'), title: button.getAttribute('title') }; })()`;

test.before(async () => {
  if (!hasDisplay) return;
  await launchHarness();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\n')}`);
});

test('renderer: collapse toggle exposes its current state and responds to clicks', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountSidebar(false)`), true, 'mounting Sidebar expanded');
  await waitFor(bodyHas('Bot A'), 10_000, 'sidebar to mount');

  const expanded = await evalJs(collapseToggleState);
  assert.ok(expanded?.label?.trim(), 'expanded toggle has an accessible name');
  assert.equal(expanded.label, expanded.title, 'expanded accessible name matches its tooltip');
  assert.equal(expanded.expanded, 'true', 'expanded sidebar exposes aria-expanded=true');

  assert.equal(
    await evalJs(`(() => { const button = document.querySelector('[data-testid="sidebar-collapse-toggle"]'); if (!button) return false; button.click(); return true; })()`),
    true,
    'clicking the sidebar collapse control',
  );
  await waitFor(
    `document.querySelector('[data-testid="sidebar-collapse-toggle"]')?.getAttribute('aria-expanded') === 'false'`,
    10_000,
    'collapse toggle state to update after click',
  );

  const collapsed = await evalJs(collapseToggleState);
  assert.ok(collapsed?.label?.trim(), 'collapsed toggle has an accessible name');
  assert.equal(collapsed.label, collapsed.title, 'collapsed accessible name matches its tooltip');
  assert.notEqual(collapsed.label, expanded.label, 'accessible name changes with the available action');
  assert.equal(collapsed.expanded, 'false', 'collapsed sidebar exposes aria-expanded=false');

  assert.equal(
    await evalJs(`(() => { const button = document.querySelector('[data-testid="sidebar-collapse-toggle"]'); if (!button) return false; button.click(); return true; })()`),
    true,
    'clicking the sidebar expand control',
  );
  await waitFor(
    `document.querySelector('[data-testid="sidebar-collapse-toggle"]')?.getAttribute('aria-expanded') === 'true'`,
    10_000,
    'expand toggle state to update after click',
  );
});

test('renderer: collapse toggle is operable with Space and Enter', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountSidebar(false)`), true, 'mounting Sidebar expanded');
  await waitFor(bodyHas('Bot A'), 10_000, 'sidebar to mount');

  const focused = await evalJs(`(() => {
    const button = document.querySelector('[data-testid="sidebar-collapse-toggle"]');
    if (!button) return false;
    button.focus();
    return document.activeElement === button;
  })()`);
  assert.equal(focused, true, 'collapse toggle can receive keyboard focus');

  // Send native browser key events through CDP rather than synthesizing a
  // DOM KeyboardEvent, whose default button activation is not trusted.
  await pressKey(' ', 'Space', 32);
  await waitFor(
    `document.querySelector('[data-testid="sidebar-collapse-toggle"]')?.getAttribute('aria-expanded') === 'false'`,
    10_000,
    'Space to collapse the sidebar',
  );

  const refocused = await evalJs(`(() => {
    const button = document.querySelector('[data-testid="sidebar-collapse-toggle"]');
    if (!button) return false;
    button.focus();
    return document.activeElement === button;
  })()`);
  assert.equal(refocused, true, 'collapse toggle remains keyboard focusable after rerender');

  await pressKey('Enter', 'Enter', 13);
  await waitFor(
    `document.querySelector('[data-testid="sidebar-collapse-toggle"]')?.getAttribute('aria-expanded') === 'true'`,
    10_000,
    'Enter to expand the sidebar',
  );
});

test('renderer: expanded sidebar shows bot names; collapsed rail hides them', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountSidebar(false)`), true, 'mounting Sidebar expanded');
  await waitFor(bodyHas('Bot A'), 10_000, 'sidebar to mount');
  assert.equal(await evalJs(nameVisible('Bot A')), 'visible', 'Bot A name visible when expanded');
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="sidebar"]').classList.contains('collapsed')`),
    false,
    'aside has no collapsed class when expanded',
  );

  assert.equal(await evalJs(`window.__mountSidebar(true)`), true, 'mounting Sidebar collapsed');
  await waitFor(bodyHas('Bot A'), 10_000, 'collapsed sidebar to mount');
  assert.equal(await evalJs(nameVisible('Bot A')), 'hidden', 'Bot A name hidden when collapsed');
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="sidebar"]').classList.contains('collapsed')`),
    true,
    'aside has collapsed class when collapsed',
  );
  // The sidebar is 64px wide in the collapsed rail.
  const width = await evalJs(`document.querySelector('[data-testid="sidebar"]').getBoundingClientRect().width`);
  assert.equal(width, 64, 'collapsed sidebar is a 64px rail');
});

test('renderer: avatar button still selects the bot while collapsed', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountSidebar(true)`), true, 'mounting Sidebar collapsed');
  await waitFor(bodyHas('Bot A'), 10_000, 'collapsed sidebar to mount');
  assert.equal(
    await evalJs(`(() => { const b = document.querySelector('button.bot-avatar[data-bot-id="bot-b"]'); if (!b) return false; b.click(); return true; })()`),
    true,
    'clicking the collapsed avatar button',
  );
  assert.equal(await evalJs(`window.__selectedBot`), 'bot-b', 'avatar click selects Bot B');
});


test('renderer: bot and thread selection state updates aria-pressed in expanded and collapsed sidebars', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs('window.__mountSidebar(false)'), true, 'mounting Sidebar expanded');
  await waitFor(bodyHas('Thread B'), 10_000, 'both thread rows to mount');

  const botState = (id) => `document.querySelector('[data-bot-id="${id}"] > button.bot-item')?.getAttribute('aria-pressed')`;
  assert.equal(await evalJs(botState('bot-a')), 'true', 'initially selected Bot A is pressed');
  assert.equal(await evalJs(botState('bot-b')), 'false', 'unselected Bot B is not pressed');
  await evalJs(`document.querySelector('[data-bot-id="bot-b"] > button.bot-item').click()`);
  await waitFor(`document.querySelector('[data-bot-id="bot-b"] > button.bot-item')?.getAttribute('aria-pressed') === 'true'`, 5_000, 'Bot B selected state to update');
  assert.equal(await evalJs(botState('bot-a')), 'false', 'previous bot selection clears');
  assert.equal(await evalJs(botState('bot-b')), 'true', 'new bot selection is exposed');

  const threadState = (title) => `document.querySelector('[data-testid="thread-row"] button.bot-item[title="${title}"]')?.getAttribute('aria-pressed')`;
  assert.equal(await evalJs(threadState('Thread A')), 'true', 'initially selected Thread A is pressed');
  assert.equal(await evalJs(threadState('Thread B')), 'false', 'unselected Thread B is not pressed');
  await evalJs(`document.querySelector('[data-testid="thread-row"] button.bot-item[title="Thread B"]').click()`);
  await waitFor(`document.querySelector('[data-testid="thread-row"] button.bot-item[title="Thread B"]')?.getAttribute('aria-pressed') === 'true'`, 5_000, 'Thread B selected state to update');
  assert.equal(await evalJs(threadState('Thread A')), 'false', 'previous thread selection clears');
  assert.equal(await evalJs(threadState('Thread B')), 'true', 'new thread selection is exposed');

  assert.equal(await evalJs('window.__mountSidebar(true)'), true, 'mounting Sidebar collapsed');
  await waitFor(bodyHas('Bot A'), 10_000, 'collapsed bot rail to mount');
  const avatarState = (id) => `document.querySelector('button.bot-avatar[data-bot-id="${id}"]')?.getAttribute('aria-pressed')`;
  assert.equal(await evalJs(avatarState('bot-a')), 'true', 'collapsed selected avatar exposes pressed state');
  assert.equal(await evalJs(avatarState('bot-b')), 'false', 'collapsed unselected avatar is not pressed');
  await evalJs(`document.querySelector('button.bot-avatar[data-bot-id="bot-b"]').click()`);
  await waitFor(`document.querySelector('button.bot-avatar[data-bot-id="bot-b"]')?.getAttribute('aria-pressed') === 'true'`, 5_000, 'collapsed Bot B selection state to update');
  assert.equal(await evalJs(avatarState('bot-a')), 'false', 'collapsed previous bot selection clears');
});


test('renderer: thread search result exposes selected state and selects the matching thread', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs('window.__mountSidebar(false)'), true, 'mounting Sidebar expanded');
  await waitFor(bodyHas('Thread A'), 10_000, 'thread list to mount');

  const search = 'document.querySelector(\'[data-testid="thread-search"]\')';
  await evalJs(`${search}.focus()`);
  await insertText('Thread');
  await waitFor(
    `document.querySelectorAll('[data-testid="thread-row"] button[aria-pressed]').length === 2`,
    5_000,
    'both matching thread search results to render',
  );

  const resultState = (title) => `document.querySelector('[data-testid="thread-row"] button.bot-item[title="${title}"]')?.getAttribute('aria-pressed')`;
  assert.equal(await evalJs(resultState('Thread A')), 'true', 'current thread search result is pressed');
  assert.equal(await evalJs(resultState('Thread B')), 'false', 'other thread search result is not pressed');

  const threadBResult = `document.querySelector('[data-testid="thread-row"] button.bot-item[title="Thread B"]')`;
  assert.equal(await ensureXFocus(), true, 'Electron harness owns X focus before thread-search Enter');
  await evalJs(`${threadBResult}.focus()`);
  assert.equal(
    await evalJs(`document.activeElement === ${threadBResult}`),
    true,
    'Thread B search result owns DOM focus before Enter',
  );
  await pressKey('Enter', 'Enter', 13);
  await waitFor(
    `${search}.value === '' && document.querySelector('[data-testid="thread-row"] button.bot-item[title="Thread B"]')?.getAttribute('aria-pressed') === 'true'`,
    5_000,
    'Enter activates the focused search result, closes search, and exposes the new selection in the thread list',
  );
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="thread-row"] button.bot-item[title="Thread A"]')?.getAttribute('aria-pressed')`),
    'false',
    'previous thread selection clears after choosing a search result with Enter',
  );

  await evalJs(`${search}.focus()`);
  await insertText('Thread');
  await waitFor(
    `document.querySelectorAll('[data-testid="thread-row"] button[aria-pressed]').length === 2`,
    5_000,
    'thread search results to render again for Space-key activation',
  );
  const threadAResult = `document.querySelector('[data-testid="thread-row"] button.bot-item[title="Thread A"]')`;
  assert.equal(await ensureXFocus(), true, 'Electron harness regains X focus before thread-search Space');
  await evalJs(`${threadAResult}.focus()`);
  assert.equal(
    await evalJs(`document.activeElement === ${threadAResult}`),
    true,
    'Thread A search result owns DOM focus before Space',
  );
  await pressKey(' ', 'Space', 32);
  await waitFor(
    `${search}.value === '' && document.querySelector('[data-testid="thread-row"] button.bot-item[title="Thread A"]')?.getAttribute('aria-pressed') === 'true'`,
    5_000,
    'Space activates the focused search result and updates the selected thread',
  );
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="thread-row"] button.bot-item[title="Thread B"]')?.getAttribute('aria-pressed')`),
    'false',
    'previous thread selection clears after choosing a search result with Space',
  );
});


test('renderer: collapsed create action exposes a localized name and supports keyboard activation', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs('window.__mountSidebar(true)'), true, 'mounting Sidebar collapsed');
  const selector = 'button.btn[aria-label="Tạo bot mới"]';
  await waitFor(`!!document.querySelector(${JSON.stringify(selector)})`, 10_000, 'localized create action to appear');
  assert.equal(await evalJs(`document.querySelector(${JSON.stringify(selector)}).getAttribute('title')`), 'Tạo bot mới', 'collapsed button exposes a matching tooltip');
  assert.equal(await evalJs(`document.querySelector(${JSON.stringify(selector)}).textContent.trim()`), '+', 'collapsed visual remains icon-only');
  assert.equal(await evalJs(`document.querySelector(${JSON.stringify(selector)}).tagName`), 'BUTTON', 'action remains a native keyboard-operable button');

  assert.equal(await ensureXFocus(), true, 'Electron harness owns X focus before keyboard activation');
  await evalJs(`document.querySelector(${JSON.stringify(selector)}).focus()`);
  assert.equal(
    await evalJs(`document.activeElement === document.querySelector(${JSON.stringify(selector)})`),
    true,
    'create action owns DOM focus before Enter',
  );
  const before = await evalJs('window.__createBotCount');
  await pressKey('Enter', 'Enter', 13);
  await waitFor(`window.__createBotCount === ${before + 1}`, 5_000, 'Enter activates the create action');
  await pressKey(' ', 'Space', 32);
  await waitFor(`window.__createBotCount === ${before + 2}`, 5_000, 'Space activates the create action');
});


test('renderer: bot and thread icon actions expose localized accessible names', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs('window.__mountSidebar(false)'), true, 'mounting Sidebar expanded');
  await waitFor(bodyHas('Thread A'), 10_000, 'thread row to mount');

  const iconButtons = await evalJs(`(() => [...document.querySelectorAll('[data-testid="sidebar"] button.icon-btn')].map((button) => ({
    title: button.getAttribute('title'),
    label: button.getAttribute('aria-label'),
  })))()`);
  assert.ok(iconButtons.length >= 10, 'bot and thread management actions are present');
  assert.equal(
    iconButtons.every((button) => button.title && button.label === button.title),
    true,
    'every icon-only management action must expose the same localized accessible name as its tooltip',
  );

  const navMenu = await evalJs(`(() => {
    const button = document.querySelector('[data-testid="sidebar-nav-menu"]');
    return button ? { title: button.getAttribute('title'), label: button.getAttribute('aria-label') } : null;
  })()`);
  assert.ok(navMenu, 'navigation menu button exists');
  assert.equal(navMenu.label, navMenu.title, 'navigation menu name matches its current localized tooltip');

  await evalJs('window.__mountSidebar(true)');
  await waitFor(`document.querySelector('[data-testid="sidebar"]')?.classList.contains('collapsed')`, 10_000, 'collapsed navigation state to commit');
  const collapsedNavMenu = await evalJs(`(() => {
    const button = document.querySelector('[data-testid="sidebar-nav-menu"]');
    return button ? { text: button.textContent.trim(), title: button.getAttribute('title'), label: button.getAttribute('aria-label') } : null;
  })()`);
  assert.equal(collapsedNavMenu.text, '⋯', 'collapsed navigation menu remains icon-only');
  assert.equal(collapsedNavMenu.label, collapsedNavMenu.title, 'collapsed menu exposes its localized accessible name');
});

 
test('renderer: Escape closes the navigation dropdown and restores focus to its trigger', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs('window.__mountSidebar(false)'), true, 'mounting Sidebar expanded');
  await waitFor(bodyHas('Thread A'), 10_000, 'sidebar to mount');

  const triggerSelector = '[data-testid="sidebar-nav-menu"]';
  assert.equal(await evalJs(`(() => {
    const trigger = document.querySelector(${JSON.stringify(triggerSelector)});
    if (!trigger) return false;
    trigger.focus();
    trigger.click();
    return document.activeElement === trigger;
  })()`), true, 'opening the navigation dropdown keeps the trigger available');

  await waitFor(
    `document.querySelector('${triggerSelector}')?.getAttribute('aria-expanded') === 'true' && !!document.querySelector('[data-testid="sidebar-nav-dropdown"]')`,
    5_000,
    'navigation dropdown to open',
  );

  assert.equal(await evalJs(`(() => {
    const firstItem = document.querySelector('[data-testid="sidebar-nav-dropdown"] button');
    if (!firstItem) return false;
    firstItem.focus();
    return document.activeElement === firstItem;
  })()`), true, 'a navigation destination can receive keyboard focus');

  await pressKey('Escape', 'Escape', 27);
  await waitFor(
    `document.querySelector('${triggerSelector}')?.getAttribute('aria-expanded') === 'false' && !document.querySelector('[data-testid="sidebar-nav-dropdown"]')`,
    5_000,
    'Escape to close and unmount the navigation dropdown',
  );

  assert.equal(
    await evalJs(`document.activeElement === document.querySelector('${triggerSelector}')`),
    true,
    'Escape returns focus to the persistent navigation trigger',
  );
});
