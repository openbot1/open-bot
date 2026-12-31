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
import { readDevToolsPort } from './cdp-active-port.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const JS_TIMEOUT_MS = 15000;

const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-sidebar-collapse-v079-'));
const bundlePath = path.join(tmpDir, 'bundle.js');
const cdpUserDataDir = path.join(tmpDir, 'electron-cdp-profile');
fs.mkdirSync(cdpUserDataDir, { recursive: true });

let child = null;
let cdpPort = null;
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];

function cdpCall(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('CDP command timed out: ' + method));
    }, JS_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error('CDP ' + method + ': ' + message.error.message));
      resolve(message.result);
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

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
  // Let Chromium allocate a unique port for every isolated Electron profile.
  // PID-derived ports can collide with other renderer smokes running in parallel.
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  let lastFetchError = null;
  let lastTargets = [];
  while (Date.now() < deadline) {
    const port = cdpPort ?? readDevToolsPort(cdpUserDataDir);
    if (port === null) {
      await sleep(500);
      continue;
    }
    cdpPort = port;
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (!response.ok) {
        lastFetchError = 'HTTP ' + response.status;
      } else {
        const targets = await response.json();
        lastTargets = Array.isArray(targets)
          ? targets.slice(0, 8).map((item) => ({ type: item.type, url: item.url }))
          : [];
        const main = Array.isArray(targets)
          ? targets.find((item) => item.type === 'page' && item.url.includes('harness.html'))
          : null;
        if (main) { pageUrl = main.webSocketDebuggerUrl; break; }
      }
    } catch (error) {
      lastFetchError = error.name + ': ' + error.message;
    }
    await sleep(500);
  }
  assert.ok(
    pageUrl,
    'CDP page target (harness.html) did not appear; port=' + (cdpPort ?? 'not-published') +
      '; lastFetchError=' + (lastFetchError ?? 'none') +
      '; targets=' + JSON.stringify(lastTargets),
  );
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
  fs.rmSync(path.join(cdpUserDataDir, 'DevToolsActivePort'), { force: true });
  cdpPort = null;
  child = spawn(ELECTRON, [tmpDir, '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + cdpUserDataDir], {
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
// The workbench keeps an agent avatar in the compact rail while hiding
// the text metadata; check layout visibility, not just the child display.
const nameVisible = (botName) => `(() => { const els = [...document.querySelectorAll('.workspace-agent-copy strong')].filter((e) => e.textContent.includes(${JSON.stringify(botName)})); if (els.length === 0) return 'missing'; return els[0].getClientRects().length > 0 ? 'visible' : 'hidden'; })()`;

test.before(async () => {
  if (!hasDisplay) return;
  await launchHarness();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\n')}`);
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
  assert.equal(await evalJs(`document.querySelector('[data-testid="sidebar-collapse-toggle"]')?.getAttribute('aria-expanded')`), 'true', 'expanded rail announces expanded state');
  assert.equal(await evalJs(`document.querySelector('[data-testid="sidebar-collapse-toggle"]')?.getAttribute('aria-controls')`), 'workspace-sidebar-scroll', 'toggle points to the controlled scroll region');
  assert.equal(await evalJs(`document.getElementById('workspace-sidebar-scroll')?.id`), 'workspace-sidebar-scroll', 'collapse control targets the actual scroll-region id');
  assert.equal(await evalJs(`document.querySelector('[data-testid="sidebar"]').getBoundingClientRect().width`), 296, 'expanded workspace rail keeps its desktop width');

  assert.equal(await evalJs(`window.__mountSidebar(true)`), true, 'mounting Sidebar collapsed');
  await waitFor(bodyHas('Bot A'), 10_000, 'collapsed sidebar to mount');
  assert.equal(await evalJs(nameVisible('Bot A')), 'hidden', 'Bot A text metadata hides when collapsed');
  assert.equal(
    await evalJs(`document.querySelector('[data-testid="sidebar"]').classList.contains('collapsed')`),
    true,
    'aside has collapsed class when collapsed',
  );
  assert.equal(await evalJs(`document.querySelector('[data-testid="sidebar-collapse-toggle"]')?.getAttribute('aria-expanded')`), 'false', 'collapsed rail announces collapsed state');
  assert.equal(await evalJs(`document.getElementById('workspace-sidebar-scroll')?.getClientRects().length > 0`), true, 'compact workspace scroll region remains visible');
  assert.equal(await evalJs(`document.querySelector('.workspace-agent-row[data-bot-id="bot-b"]')?.getClientRects().length > 0`), true, 'agent avatar remains available in compact rail');
  assert.equal(await evalJs(`document.querySelector('.workspace-conversations') ? getComputedStyle(document.querySelector('.workspace-conversations')).display : 'missing'`), 'none', 'conversation text list hides in compact rail');
  // The compact workspace rail is 72px wide; its 32px agent avatars remain
  // directly selectable and are not replaced by a dead decorative icon.
  const width = await evalJs(`document.querySelector('[data-testid="sidebar"]').getBoundingClientRect().width`);
  assert.equal(width, 72, 'collapsed sidebar is a 72px compact rail');
});

test('renderer: avatar button still selects the bot while collapsed', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountSidebar(true)`), true, 'mounting Sidebar collapsed');
  await waitFor(bodyHas('Bot A'), 10_000, 'collapsed sidebar to mount');
  assert.equal(
    await evalJs(`(() => { const b = document.querySelector('button.workspace-agent-select[data-bot-id="bot-b"]'); if (!b) return false; b.click(); return true; })()`),
    true,
    'clicking the collapsed agent avatar control',
  );
  assert.equal(await evalJs(`window.__selectedBot`), 'bot-b', 'avatar click selects Bot B');
});

test('renderer: primary and secondary workspace navigation invoke callbacks and reset the native disclosure', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs('window.__mountSidebar(false)'), true, 'mount the expanded live Sidebar');
  await waitFor(bodyHas('Bot A'), 10_000, 'expanded Sidebar to mount');

  assert.equal(await evalJs('(() => { const button = document.querySelector("[data-nav-key=\\\"dashboard\\\"]"); if (!button) return false; button.click(); return true; })()'),
    true, 'activate the persistent Dashboard destination');
  assert.equal(await evalJs('window.__sidebarCalls?.some((call) => call.type === "openDashboard")'),
    true, 'Dashboard activation reaches the owning App callback');

  assert.equal(await evalJs('(() => { const disclosure = document.querySelector("[data-testid=\\\"workspace-tools-toggle\\\"]"); if (!disclosure) return false; disclosure.click(); return true; })()'),
    true, 'open the native Tools & Destinations disclosure');
  await waitFor('document.querySelector("[data-testid=\\\"workspace-tools\\\"]")?.open === true',
    5_000, 'native disclosure open');
  const filtered = await evalJs('(() => {'
    + 'const input = document.querySelector("[data-testid=\\\"workspace-tool-search\\\"]");'
    + 'if (!input) return false;'
    + 'const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;'
    + 'if (!setter) return false; setter.call(input, "Canvas");'
    + 'input.dispatchEvent(new Event("input", { bubbles: true }));'
    + 'return [...document.querySelectorAll(".workspace-tool-row")].some((button) => button.textContent.includes("Canvas"));'
    + '})()');
  assert.equal(filtered, true, 'tool search narrows to a real Canvas destination');
  assert.equal(await evalJs('(() => { const button = document.querySelector("[data-nav-key=\\\"canvas\\\"]"); if (!button) return false; button.click(); return true; })()'),
    true, 'activate the filtered Canvas destination');
  await waitFor('document.querySelector("[data-testid=\\\"workspace-tools\\\"]")?.open === false'
    + ' && document.querySelector("[data-testid=\\\"workspace-tool-search\\\"]")?.value === ""',
    5_000, 'destination activation closes disclosure and clears its filter');
  assert.equal(await evalJs('window.__sidebarCalls?.some((call) => call.type === "openCanvas")'),
    true, 'Canvas activation reaches the owning App callback');
});

test('renderer: Automations is discoverable inside the Automate destination group and invokes its App callback', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs('window.__mountSidebar(false)'), true, 'mount the expanded Sidebar');
  await waitFor(bodyHas('Bot A'), 10_000, 'sidebar to render');
  assert.equal(await evalJs('(() => { const disclosure = document.querySelector("[data-testid=\\\"workspace-tools-toggle\\\"]"); if (!disclosure) return false; disclosure.click(); return true; })()'),
    true, 'open the tools and destinations disclosure');
  await waitFor('document.querySelector("[data-testid=\\\"workspace-tools\\\"]")?.open === true',
    5_000, 'destination disclosure open');

  const grouped = await evalJs('(() => {'
    + 'const groups = [...document.querySelectorAll(".workspace-tool-group")];'
    + 'const automate = document.querySelector(".workspace-tool-group[data-nav-group=automate]");'
    + 'const item = automate?.querySelector("[data-nav-key=\\\"automations\\\"]");'
    + 'return { heading: automate?.querySelector("h3")?.textContent.trim() ?? null,'
    + 'label: item?.textContent.trim() ?? null,'
    + 'visible: Boolean(item && item.getClientRects().length),'
    + 'groupCount: groups.length };'
    + '})()');
  assert.ok(grouped.heading, 'the Automate category has a localized heading');
  assert.ok(grouped.label, 'the localized Automations destination is rendered');
  assert.equal(grouped.visible, true, 'Automations is visible inside the open disclosure');
  assert.equal(await evalJs('document.querySelectorAll(".workspace-primary-nav [data-nav-key=\\\"automations\\\"]").length'), 1,
    'Automations remains one pinned primary workspace shortcut');
  assert.equal(await evalJs('(() => { const group = document.querySelector(".workspace-tool-group[data-nav-group=automate]"); return group?.querySelectorAll("[data-nav-key=\\\"automations\\\"]").length ?? 0; })()'), 1,
    'Automations appears once inside its categorized Automate group');

  assert.equal(await evalJs('(() => { const group = document.querySelector(".workspace-tool-group[data-nav-group=automate]"); const button = group?.querySelector("[data-nav-key=\\\"automations\\\"]"); if (!button) return false; button.click(); return true; })()'),
    true, 'activate the categorized Automations entry');
  assert.equal(await evalJs('window.__sidebarCalls?.some((call) => call.type === "openAutomations")'),
    true, 'navigation invokes the owner App callback');
  assert.equal(await evalJs('document.querySelector("[data-testid=\\\"workspace-tools\\\"]")?.open'),
    false, 'activating Automations closes the disclosure');
});

test('renderer: conversation create, rename and delete are wired to owner callbacks with an accessible confirmation', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs('window.__mountSidebar(false)'), true, 'mount Sidebar with a real conversation fixture');
  await waitFor(bodyHas('Conversation A'), 10_000, 'conversation fixture to render');

  assert.equal(await evalJs('(() => { const button = document.querySelector("[data-testid=\\\"thread-new\\\"]"); if (!button || button.disabled) return false; button.click(); return true; })()'),
    true, 'create conversation action is available');
  assert.equal(await evalJs('window.__sidebarCalls?.some((call) => call.type === "createThread")'),
    true, 'create action invokes the parent callback');

  assert.equal(await evalJs('(() => { const button = document.querySelector(".workspace-conversation-actions button[aria-label]"); if (!button) return false; button.click(); return true; })()'),
    true, 'open the visible conversation rename action');
  await waitFor('!!document.querySelector("[data-testid=\\\"thread-rename-input\\\"]")',
    5_000, 'rename input');
  const renamed = await evalJs('(() => {'
    + 'const input = document.querySelector("[data-testid=\\\"thread-rename-input\\\"]");'
    + 'if (!input) return false;'
    + 'const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;'
    + 'if (!setter) return false; setter.call(input, "Sidebar Harness Renamed");'
    + 'input.dispatchEvent(new Event("input", { bubbles: true }));'
    + 'input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));'
    + 'return true; })()');
  assert.equal(renamed, true, 'rename action accepts a new title');
  assert.equal(await evalJs('window.__sidebarCalls?.some((call) => call.type === "renameThread" && call.title === "Sidebar Harness Renamed")'),
    true, 'rename action invokes the parent callback with the changed title');

  assert.equal(await evalJs('(() => { const button = document.querySelector(".workspace-conversation-actions button[aria-label] + button[aria-label]"); if (!button) return false; button.click(); return true; })()'),
    true, 'open the conversation delete confirmation');
  await waitFor('!!document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"]")',
    5_000, 'conversation delete alert dialog');
  const accessibleDialog = await evalJs('(() => {'
    + 'const dialog = document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"]");'
    + 'const labelledBy = dialog?.getAttribute("aria-labelledby");'
    + 'const describedBy = dialog?.getAttribute("aria-describedby");'
    + 'return { role: dialog?.getAttribute("role"), modal: dialog?.getAttribute("aria-modal"),'
    + 'title: labelledBy ? document.getElementById(labelledBy)?.textContent.trim() : "",'
    + 'description: describedBy ? document.getElementById(describedBy)?.textContent.trim() : "",'
    + 'focusedCancel: document.activeElement === dialog?.querySelector(".btn.secondary") };'
    + '})()');
  assert.equal(accessibleDialog.role, 'alertdialog', 'confirmation has alertdialog role');
  assert.equal(accessibleDialog.modal, 'true', 'confirmation is modal');
  assert.ok(accessibleDialog.title.length > 0, 'confirmation has a programmatic title');
  assert.ok(accessibleDialog.description.length > 0, 'confirmation has programmatic description');
  assert.equal(accessibleDialog.focusedCancel, true, 'safe Cancel control receives initial focus');

  await cdpCall('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await cdpCall('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.equal(await evalJs('document.activeElement === document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"] .btn.danger")'),
    true, 'Tab moves from safe Cancel to the destructive action');
  await cdpCall('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await cdpCall('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.equal(await evalJs('document.activeElement === document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"] .btn.secondary")'),
    true, 'Tab from the final action wraps to the first dialog control');
  await cdpCall('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
  await cdpCall('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
  assert.equal(await evalJs('document.activeElement === document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"] .btn.danger")'),
    true, 'Shift+Tab from the first control wraps to the final dialog control');
  await cdpCall('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await cdpCall('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await waitFor('!document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"]")',
    5_000, 'Escape dismisses the delete confirmation');
  assert.equal(await evalJs('document.activeElement === document.querySelector(".workspace-conversation-actions button[aria-label] + button[aria-label]")'),
    true, 'closing the dialog restores focus to the triggering delete action');
  assert.equal(await evalJs('window.__sidebarCalls?.some((call) => call.type === "deleteThread")'),
    false, 'Escape cancels deletion without invoking the parent callback');

  assert.equal(await evalJs('(() => { const button = document.querySelector(".workspace-conversation-actions button[aria-label] + button[aria-label]"); if (!button) return false; button.click(); return true; })()'),
    true, 'reopen the delete confirmation');
  await waitFor('!!document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"]")',
    5_000, 'delete confirmation reopened');
  assert.equal(await evalJs('(() => { const button = document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"] .btn.danger"); if (!button) return false; button.click(); return true; })()'),
    true, 'confirm the conversation deletion');
  assert.equal(await evalJs('window.__sidebarCalls?.some((call) => call.type === "deleteThread" && call.threadId === "thread-a")'),
    true, 'delete confirmation invokes the parent callback with the selected thread id');
  assert.equal(await evalJs('document.activeElement === document.querySelector("[data-testid=\\\"thread-new\\\"]")'),
    true, 'deleting the thread restores focus to the persistent new-thread action');
});

test('renderer: expanding the sidebar resets the controlled route scroll to its first destination', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountSidebar(true)`), true, 'mounting Sidebar collapsed');
  await waitFor(bodyHas('Bot A'), 10_000, 'collapsed sidebar to mount');

  const scrolled = await evalJs(`(() => {
    const region = document.getElementById('workspace-sidebar-scroll');
    if (!region) return null;
    region.style.height = '48px';
    region.style.maxHeight = '48px';
    region.style.flex = '0 0 48px';
    region.style.overflowY = 'auto';
    region.scrollTop = region.scrollHeight;
    return { scrollTop: region.scrollTop, scrollHeight: region.scrollHeight };
  })()`);
  assert.ok(scrolled && scrolled.scrollHeight > 48 && scrolled.scrollTop > 0,
    'fixture starts with a real nonzero scroll offset before expanding');

  assert.equal(
    await evalJs(`(() => { const button = document.querySelector('[data-testid="sidebar-collapse-toggle"]'); if (!button) return false; button.click(); return true; })()`),
    true,
    'expanding the collapsed workspace rail',
  );
  await waitFor(
    `document.querySelector('[data-testid="sidebar-collapse-toggle"]')?.getAttribute('aria-expanded') === 'true' && document.getElementById('workspace-sidebar-scroll')?.scrollTop === 0`,
    5_000,
    'expanded route navigation to reset to the first destination after the layout commit',
  );
});
