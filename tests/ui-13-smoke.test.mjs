/**
 * CDP smoke for UI-13 (v0.61) — the REAL Electron app under xvfb.
 *
 * Drives the replacement workbench in the production build:
 * - Persistent workspace navigation, separate agent/conversation lists,
 *   a searchable tools directory, and the collapsible chat context inspector.
 * - Manual theme: Settings → General → theme select Dark sets
 *   `data-theme="dark"` on <html> and survives a reload; Light sets
 *   `data-theme="light"`.
 * - Command palette: Ctrl+K opens it; typing filters to a screen and
 *   Enter opens it; typing the bot name and Enter jumps to its chat;
 *   Esc closes the palette. Typing `/hello` picks the slash command
 *   from a second bot's real registry and inserts it into the
 *   composer (the palette → composer seam).
 * - Delete-bot modal: the bot-row 🗑️ opens the in-app confirm modal
 *   (no native dialog); Esc cancels and the bot stays; confirming
 *   deletes the bot.
 * - Cron builder: the Automations cron form shows the visual builder
 *   with a plain-language summary; the "Every hour" preset composes
 *   `0 * * * *`.
 * - Bot colour: editing the sample bot and picking the moss swatch
 *   turns its sidebar + chat-header avatar moss (#65724d).
 *
 * No live run is needed (the sample bot has no key); everything here
 * is UI state. Fails on any uncaught renderer exception.
 *
 * Skips when there is no DISPLAY — same convention as the other smokes.
 *
 * Run: xvfb-run -a node --test tests/ui-13-smoke.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';
import { readDevToolsPort } from './cdp-active-port.mjs';
import { createCdpHarness } from './cdp-wait.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const APP_DIR = path.join(REPO, 'apps', 'desktop');

const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const xdgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-ui13-smoke-xdg-'));
const cdpUserDataDir = path.join(xdgDir, 'electron-cdp-profile');
fs.mkdirSync(cdpUserDataDir, { recursive: true });
// Smoke workspaces must sit under an allowed root (~/workspace).
const WORKSPACE_ROOT = path.join(os.homedir(), 'workspace');
const slashWs = path.join(WORKSPACE_ROOT, `open-bot-ui13-slash-${process.pid}`);
let child = null;
let childSpawnError = null;
let childExit = null;
let childStderr = '';
let cdpPort = null;
let ws = null;
const pageExceptions = [];

// v0.94b: shared CDP harness (tests/cdp-wait.mjs) — 5s evaluate
// attempts retried until the step deadline, EVAL_BUSY sentinel (a
// timeout is never a pass). Direct callers use evalJsStrict, which
// throws honestly on a slow renderer instead of returning a value
// an assert would misread. The closure reads the CURRENT ws, so the
// reloadApp reconnect keeps working.
const cdp = createCdpHarness((text) => ws.send(text));
const { evalJsStrict, waitFor } = cdp;

const secondaryModalEvidenceStates = [];

async function captureSecondaryModalEvidence(state, prefix) {
  if (process.env.SECONDARY_MODAL_EVIDENCE !== '1') return;
  const revision = process.env.SECONDARY_MODAL_EVIDENCE_HEAD_SHA;
  assert.match(revision ?? '', /^[0-9a-f]{40}$/, 'secondary modal evidence must identify the exact PR head');
  const output = path.join(REPO, 'artifacts', 'ui-acceptance', 'secondary-modals');
  fs.mkdirSync(output, { recursive: true });
  const screenshots = [];
  const capture = async (width, height, mobile, filename) => {
    await cdp.cdpCall('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    const result = await cdp.cdpCall('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    assert.ok(result.data, 'Chromium returned screenshot bytes');
    fs.writeFileSync(path.join(output, filename), Buffer.from(result.data, 'base64'));
    screenshots.push(filename);
  };
  try {
    await cdp.cdpCall('Page.enable');
    await capture(1440, 900, false, `${prefix}-desktop-1440x900.png`);
    await capture(390, 844, true, `${prefix}-mobile-390x844.png`);
  } finally {
    await cdp.cdpCall('Emulation.clearDeviceMetricsOverride').catch(() => {});
  }
  secondaryModalEvidenceStates.push({
    state,
    screenshots,
    viewports: [{ width: 1440, height: 900 }, { width: 390, height: 844 }],
  });
  fs.writeFileSync(path.join(output, 'secondary-modal-evidence.json'), JSON.stringify({
    headSha: revision,
    runtime: 'real Electron / Chromium DevTools Protocol',
    component: 'Production workbench modal flows',
    states: secondaryModalEvidenceStates,
  }, null, 2) + '\n');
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
      cdp.handleMessage(m);
    };
  });
}

async function connectCdp() {
  // Each smoke uses a private profile and Chromium's OS-assigned port.
  // PID-derived ports can collide with other Electron tests in parallel shards.
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  let lastFetchError = null;
  let lastTargets = [];
  while (Date.now() < deadline) {
    if (childSpawnError || childExit) break;
    // Chromium can publish its loopback endpoint on stderr before or
    // instead of completing DevToolsActivePort. Preserve the runner output
    // and use the existing parser fallback rather than waiting a full
    // deadline with no diagnostic.
    const port = cdpPort ?? readDevToolsPort(cdpUserDataDir, undefined, childStderr);
    if (port === null) {
      await sleep(500);
      continue;
    }
    cdpPort = port;
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/json/list');
      if (!response.ok) {
        lastFetchError = 'HTTP ' + response.status;
      } else {
        const targets = await response.json();
        lastTargets = Array.isArray(targets)
          ? targets.slice(0, 8).map((item) => ({ type: item.type, url: item.url }))
          : [];
        const main = Array.isArray(targets)
          ? targets.find((item) => item.type === 'page' && item.url.includes('index.html'))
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
    'CDP page target (index.html) did not appear; port=' + (cdpPort ?? 'not-published') +
      '; spawnError=' + (childSpawnError ?? 'none') +
      '; exit=' + (childExit ? JSON.stringify(childExit) : 'still-running') +
      '; lastFetchError=' + (lastFetchError ?? 'none') +
      '; targets=' + JSON.stringify(lastTargets) +
      '; stderrTail=' + (childStderr.trim().slice(-3000) || '<empty>'),
  );
  await attachWs(pageUrl);
  cdp.send('Runtime.enable');
  // v0.94b: mount poll via the shared waitFor — short 5s attempts
  // retried until the unchanged 30s deadline.
  await waitFor(
    `document.getElementById('root')?.children.length ?? 0`,
    30_000,
    'React to mount in the app window',
  );
}

async function launchApp() {
  fs.rmSync(path.join(cdpUserDataDir, 'DevToolsActivePort'), { force: true });
  cdpPort = null;
  childSpawnError = null;
  childExit = null;
  childStderr = '';
  child = spawn(ELECTRON, ['.', '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + cdpUserDataDir], {
    cwd: APP_DIR,
    env: { ...process.env, XDG_CONFIG_HOME: xdgDir, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.once('error', (error) => {
    childSpawnError = `${error.name}: ${error.message}`;
  });
  child.once('exit', (code, signal) => {
    childExit = { code, signal };
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    childStderr = (childStderr + chunk).slice(-8_000);
  });
  await connectCdp();
}

async function reloadApp() {
  try {
    cdp.send('Runtime.evaluate', { expression: 'location.reload()', returnByValue: true });
  } catch { /* socket drops on navigation — expected */ }
  await sleep(2000);
  cdp.clearPending();
  await connectCdp();
}

async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  cdp.clearPending();
  if (!child) return;
  const proc = child;
  child = null;
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  proc.kill('SIGTERM');
  await Promise.race([exited, sleep(5000).then(() => proc.kill('SIGKILL'))]);
}

async function clickButtonByText(text) {
  return evalJsStrict(`(() => {
    const b = [...document.querySelectorAll('button')].find((el) => el.textContent.includes(${JSON.stringify(text)}));
    if (!b || b.disabled) return false;
    b.click();
    return true;
  })()`);
}

async function openAndCloseQuickFindFromSidebar(label) {
  assert.equal(
    await evalJsStrict(`(() => {
      const button = document.querySelector('[data-testid="sidebar-quick-find"]');
      if (!button || button.disabled || button.getClientRects().length === 0) return false;
      button.focus();
      if (document.activeElement !== button) return false;
      button.click();
      return true;
    })()`),
    true,
    `${label}: Quick Find is visible, focusable and clickable`,
  );
  await waitFor(
    `!!document.querySelector('[data-testid="command-palette"]')`,
    10_000,
    `${label}: Quick Find opens the real Command Palette`,
  );
  await waitFor(
    `document.activeElement?.dataset.testid === 'command-palette-input'`,
    10_000,
    `${label}: focus enters the palette search input`,
  );
  assert.equal(
    await dispatchKey('[data-testid="command-palette-input"]', 'Escape'),
    true,
    `${label}: Escape closes the Command Palette`,
  );
  await waitFor(
    `!document.querySelector('[data-testid="command-palette"]')`,
    10_000,
    `${label}: palette closes`,
  );
  await waitFor(
    `document.activeElement?.dataset.testid === 'sidebar-quick-find'`,
    10_000,
    `${label}: focus returns to the Quick Find trigger`,
  );
}

/** Set a React-controlled <select> value (native setter + change event). */
async function setSelect(selector, value) {
  return evalJsStrict(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
}

/** Type into a React-controlled <input> (native setter + input event). */
async function typeIntoInput(selector, text) {
  return evalJsStrict(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(text)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
}

async function dispatchKey(targetSelector, key, extra = {}) {
  return evalJsStrict(`(() => {
    const target = ${targetSelector ? `document.querySelector(${JSON.stringify(targetSelector)})` : 'document.body'};
    if (!target) return false;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, ...${JSON.stringify(extra)} }));
    return true;
  })()`);
}

test.before(async () => {
  if (!hasDisplay) return;
  await launchApp();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(xdgDir, { recursive: true, force: true });
  fs.rmSync(slashWs, { recursive: true, force: true });
});

test('smoke UI-13: nav menu, theme, palette, delete modal, cron builder', { skip: !hasDisplay }, async () => {
  // Fresh profile → onboarding → one-click sample bot (the UI-10 flow
  // the rest of this test builds on).
  await waitFor(`!!document.querySelector('.onboarding')`, 30_000, 'onboarding on a fresh profile');
  assert.equal(await clickButtonByText('Tạo bot mẫu'), true, 'clicking the sample-bot button');
  await waitFor(
    `!document.querySelector('.onboarding') && !!document.querySelector('.chat-input textarea')`,
    30_000,
    'chat to appear after sample-bot creation',
  );
  await waitFor(
    `!!document.querySelector('[data-testid="chat-send-shortcut-hint"]')`,
    10_000,
    'persistent Enter / Shift+Enter guidance to render below the composer',
  );
  const shortcutHint = await evalJsStrict(`(() => {
    const hint = document.querySelector('[data-testid="chat-send-shortcut-hint"]');
    const composer = hint?.closest('.composer-box');
    const input = composer?.querySelector('textarea');
    const describedBy = input?.getAttribute('aria-describedby') ?? null;
    return {
      visible: !!hint && hint.getClientRects().length > 0,
      text: hint?.textContent?.trim() ?? '',
      inputFound: !!input,
      inputTestId: input?.getAttribute('data-testid') ?? null,
      describedBy,
      described: describedBy === 'chat-send-shortcut-hint',
      composerTextareas: composer?.querySelectorAll('textarea').length ?? 0,
    };
  })()`);
  assert.equal(shortcutHint.visible, true, 'shortcut guidance is visibly rendered in the real composer');
  assert.match(shortcutHint.text, /Enter.*Shift\+Enter/s, 'shortcut text covers send and newline behavior');
  assert.equal(shortcutHint.described, true, 'the composer textarea references its persistent shortcut help: ' + JSON.stringify(shortcutHint));

  // --- Workbench shell: persistent primary navigation + functional tool directory. ---
  assert.equal(await evalJsStrict(`!!document.querySelector('[data-testid="app-shell"]')`), true, 'desktop app shell has its stable root selector');
  await waitFor(
    `!!document.querySelector('[data-testid="chat-context-panel"]') && document.querySelector('[data-testid="chat-context-panel"]').hidden === true && document.querySelector('[data-testid="chat-context-toggle"]')?.getAttribute('aria-expanded') === 'false'`,
    10_000,
    'chat context inspector starts collapsed to preserve the reading workspace',
  );
  assert.equal(
    await evalJsStrict(`document.querySelectorAll('[data-workspace-nav]').length`),
    7,
    'seven primary workspaces remain persistently visible',
  );
  assert.equal(
    await evalJsStrict(`document.querySelector('[data-testid="workspace-tools"]') !== null`),
    true,
    'tools and destinations directory is present',
  );
  assert.equal(
    await evalJsStrict(`(() => { const b = document.querySelector('[data-testid="chat-context-toggle"]'); if (!b || b.getAttribute('aria-expanded') !== 'false') return false; b.click(); return true; })()`),
    true,
    'collapsed context panel can be opened from the header',
  );
  await waitFor(`document.querySelector('[data-testid="chat-context-panel"]')?.hidden === false`, 10_000, 'context panel to open');
  assert.equal(
    await evalJsStrict(`(() => { const b = document.querySelector('[data-testid="chat-context-toggle"]'); if (!b || b.getAttribute('aria-expanded') !== 'true') return false; b.click(); return true; })()`),
    true,
    'context panel can be hidden from the header',
  );
  await waitFor(`document.querySelector('[data-testid="chat-context-panel"]')?.hidden === true`, 10_000, 'context panel to hide');
  assert.equal(
    await evalJsStrict(`(() => { const b = document.querySelector('[data-testid="chat-context-toggle"]'); if (!b || b.getAttribute('aria-expanded') !== 'false') return false; b.click(); return true; })()`),
    true,
    'context panel can be restored from the header',
  );
  await waitFor(`document.querySelector('[data-testid="chat-context-panel"]')?.hidden === false`, 10_000, 'context panel to reopen');

  const navInventory = await evalJsStrict(`(() => {
    const toggle = document.querySelector('[data-testid="workspace-tools-toggle"]');
    const tools = toggle?.closest('details');
    if (!toggle || !tools) return null;
    if (!tools.open) toggle.click();
    if (!tools.open) return null;
    const keys = [...document.querySelectorAll('[data-nav-key]')].map((b) => b.getAttribute('data-nav-key'));
    const duplicates = [...new Set(keys.filter((key, index) => keys.indexOf(key) !== index))].sort();
    return { keys: [...new Set(keys)].sort().join(','), duplicates: duplicates.join(',') };
  })()`);
  assert.equal(
    navInventory.keys,
    'a2a,acp-control,agent-teams,agent-teams-v2,agent-teams-v3,agui,automations,bot-marketplace,canvas,channels,chat,computers,connected-apps,dashboard,doctor-team,eval-fleet,eval-harness,eval-v111,event-stream,eventlog,fleet,fleet-console,group,harness2,internet-data,marketplace,mcp,mcp-apps,mcp-tasks,mcp-tasks-monitor,memory,plans,plugin-marketplace,runlog,settings,skills,team,tools,voice-sessions',
    'all 38 unique destinations plus Chat remain available',
  );
  assert.equal(navInventory.duplicates, 'automations',
    'only the Automations destination is intentionally available as both a pinned shortcut and a categorized entry');
  assert.equal(
    await evalJsStrict(`(() => { const b = document.querySelector('[data-workspace-nav="settings"]'); if (!b) return false; b.click(); return true; })()`),
    true,
    'opening Settings from the persistent workspace navigation',
  );
  await waitFor(`!!document.querySelector('[data-testid="theme-select"]')`, 15_000, 'Settings General tab with the theme select');
  assert.equal(
    await evalJsStrict(`document.querySelector('[data-workspace-nav="settings"]')?.getAttribute('aria-current')`),
    'page',
    'active workspace destination is programmatically identified',
  );

  // --- Theme: Dark applies + survives reload; Light applies. ---
  assert.equal(await setSelect('[data-testid="theme-select"]', 'dark'), true, 'choosing Dark');
  assert.equal(
    await evalJsStrict(`document.documentElement.getAttribute('data-theme')`),
    'dark',
    'data-theme must be dark after picking Dark',
  );
  await reloadApp();
  await waitFor(`!!document.querySelector('.chat-input textarea')`, 30_000, 'chat input after reload');
  assert.equal(
    await evalJsStrict(`document.documentElement.getAttribute('data-theme')`),
    'dark',
    'data-theme must still be dark after reload (persisted choice)',
  );
  assert.equal(
    await evalJsStrict(`localStorage.getItem('open-bot:theme')`),
    'dark',
    'theme choice must be stored in localStorage',
  );
  assert.equal(
    await evalJsStrict(`(() => { const b = document.querySelector('[data-workspace-nav="settings"]'); if (!b) return false; b.click(); return true; })()`),
    true,
    'reopening Settings from persistent workspace navigation',
  );
  await waitFor(`!!document.querySelector('[data-testid="theme-select"]')`, 15_000, 'theme select again');
  assert.equal(await setSelect('[data-testid="theme-select"]', 'light'), true, 'choosing Light');
  assert.equal(
    await evalJsStrict(`document.documentElement.getAttribute('data-theme')`),
    'light',
    'data-theme must be light after picking Light',
  );
  assert.equal(await setSelect('[data-testid="theme-select"]', 'system'), true, 'back to System');
  assert.equal(
    await evalJsStrict(`document.documentElement.getAttribute('data-theme')`),
    null,
    'data-theme must be gone again in System mode',
  );

  // --- Palette: Ctrl+K → filter to a screen → Enter opens it. ---
  assert.equal(await dispatchKey(null, 'k', { ctrlKey: true }), true, 'dispatching Ctrl+K');
  await waitFor(`!!document.querySelector('[data-testid="command-palette"]')`, 10_000, 'palette to open on Ctrl+K');
  await waitFor(`document.querySelectorAll('.command-palette .palette-item').length > 0`, 10_000, 'palette results to render');
  const paletteVisual = await evalJsStrict(`(() => {
    const rows = [...document.querySelectorAll('.command-palette .palette-item')];
    const active = document.querySelector('.command-palette .palette-item.active');
    return {
      count: rows.length,
      icons: rows.filter((row) => !!row.querySelector('.palette-item-main > svg.icon[aria-hidden="true"]')).length,
      activeBackground: active ? getComputedStyle(active).backgroundColor : '',
      placeholderOpacity: getComputedStyle(document.querySelector('.command-palette-input'), '::placeholder').opacity,
    };
  })()`);
  assert.ok(paletteVisual.count > 0, 'Command Palette renders real results');
  assert.equal(paletteVisual.icons, paletteVisual.count, 'every result uses the shared decorative SVG icon');
  assert.notEqual(paletteVisual.activeBackground, 'rgb(37, 99, 235)', 'selected result is not Tailwind blue');
  assert.notEqual(paletteVisual.activeBackground, 'rgb(79, 140, 255)', 'selected result is not generic bright blue');
  assert.equal(paletteVisual.placeholderOpacity, '1', 'palette placeholder keeps full-contrast opacity');
  if (process.env.OBSIDIAN_PALETTE_EVIDENCE === '1') {
    const dir = path.join(REPO, 'artifacts', 'ui-acceptance', 'obsidian-signal-palette');
    fs.mkdirSync(dir, { recursive: true });
    await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
      width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
    });
    await sleep(250);
    const desktopGeometry = await evalJsStrict(`(() => { const r = document.querySelector('.command-palette').getBoundingClientRect(); return { left: r.left, right: r.right, viewport: window.innerWidth }; })()`);
    assert.ok(desktopGeometry.left >= 0 && desktopGeometry.right <= desktopGeometry.viewport,
      'desktop palette stays inside its viewport: ' + JSON.stringify(desktopGeometry));
    const desktop = await cdp.cdpCall('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(dir, 'command-palette-desktop-1440x900.png'), Buffer.from(desktop.data, 'base64'));
    await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    });
    await sleep(250);
    const mobileGeometry = await evalJsStrict(`(() => { const r = document.querySelector('.command-palette').getBoundingClientRect(); return { left: r.left, right: r.right, viewport: window.innerWidth }; })()`);
    assert.ok(mobileGeometry.left >= 0 && mobileGeometry.right <= mobileGeometry.viewport,
      'phone palette stays inside its 390px viewport: ' + JSON.stringify(mobileGeometry));
    const mobile = await cdp.cdpCall('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(dir, 'command-palette-mobile-390x844.png'), Buffer.from(mobile.data, 'base64'));

    // The status node must exist before filtering, remain the same node while
    // results disappear, and be the combobox description only in the empty state.
    const persistentStatusBefore = await evalJsStrict(`(() => {
      const input = document.querySelector('[data-testid="command-palette-input"]');
      const status = document.querySelector('.palette-empty');
      const listbox = document.querySelector('#command-palette-options');
      return {
        id: status?.id ?? '',
        role: status?.getAttribute('role'),
        live: status?.getAttribute('aria-live'),
        atomic: status?.getAttribute('aria-atomic'),
        text: status?.textContent?.trim() ?? '',
        outsideListbox: !!status && !!listbox && !listbox.contains(status),
        describedBy: input?.getAttribute('aria-describedby'),
        silentClass: status?.classList.contains('palette-empty-silent') ?? false,
      };
    })()`);
    assert.ok(persistentStatusBefore.id, 'the polite status node exists before filtering');
    assert.equal(persistentStatusBefore.role, 'status');
    assert.equal(persistentStatusBefore.live, 'polite');
    assert.equal(persistentStatusBefore.atomic, 'true');
    assert.equal(persistentStatusBefore.text, '', 'the persistent status is silent while results exist');
    assert.equal(persistentStatusBefore.outsideListbox, true);
    assert.equal(persistentStatusBefore.silentClass, true, 'the mounted status is visually clipped while results exist');
    assert.equal(persistentStatusBefore.describedBy, null, 'combobox does not describe the empty status when results exist');

    assert.equal(
      await typeIntoInput('[data-testid="command-palette-input"]', 'zzzz__no_match_openbot_812__'),
      true,
      'typing a query with no matching Command Palette results',
    );
    await waitFor(
      `(() => {
        const input = document.querySelector('[data-testid="command-palette-input"]');
        const statusId = input?.getAttribute('aria-describedby');
        const status = statusId ? document.getElementById(statusId) : null;
        const listbox = document.querySelector('#command-palette-options');
        return !!status && status.classList.contains('palette-empty')
          && !!listbox && status.textContent.trim().length > 0
          && listbox.querySelectorAll('[role="option"]').length === 0;
      })()`,
      10_000,
      'persistent status to announce the empty result state beside an empty listbox',
    );
    const emptyStateVisual = await evalJsStrict(`(() => {
      const input = document.querySelector('[data-testid="command-palette-input"]');
      const statusId = input?.getAttribute('aria-describedby');
      const status = statusId ? document.getElementById(statusId) : null;
      const listbox = document.querySelector('#command-palette-options');
      return {
        text: status?.textContent?.trim() ?? '',
        role: status?.getAttribute('role'),
        live: status?.getAttribute('aria-live'),
        atomic: status?.getAttribute('aria-atomic'),
        outsideListbox: !!status && !!listbox && !listbox.contains(status),
        describedBy: statusId,
        statusId: status?.id ?? '',
        optionCount: listbox?.querySelectorAll('[role="option"]').length ?? -1,
        activeDescendant: input?.getAttribute('aria-activedescendant') ?? null,
        resultCountText: document.querySelector('.command-palette-count')?.textContent?.trim() ?? '',
        silentClass: status?.classList.contains('palette-empty-silent') ?? true,
      };
    })()`);
    assert.equal(emptyStateVisual.role, 'status', 'empty results expose a status role');
    assert.equal(emptyStateVisual.live, 'polite', 'empty results announce politely');
    assert.equal(emptyStateVisual.atomic, 'true', 'empty status is announced atomically');
    assert.equal(emptyStateVisual.outsideListbox, true, 'empty status is outside the options listbox');
    assert.equal(emptyStateVisual.describedBy, emptyStateVisual.statusId, 'combobox describes the empty status');
    assert.equal(emptyStateVisual.statusId, persistentStatusBefore.id, 'the same status node persists across filtering');
    assert.equal(emptyStateVisual.silentClass, false, 'the empty-state message is visible after filtering');
    assert.equal(emptyStateVisual.optionCount, 0, 'zero-result listbox contains no options');
    assert.equal(emptyStateVisual.activeDescendant, null, 'combobox does not reference a missing active option');
    assert.equal(emptyStateVisual.resultCountText, '', 'the nonzero result-count status stays silent when no results match');
    assert.ok(emptyStateVisual.text.length > 0, 'localized empty-state message is visible');

    const emptyMobileGeometry = await evalJsStrict(`(() => {
      const r = document.querySelector('.command-palette').getBoundingClientRect();
      return { left: r.left, right: r.right, viewport: window.innerWidth };
    })()`);
    assert.ok(emptyMobileGeometry.left >= 0 && emptyMobileGeometry.right <= emptyMobileGeometry.viewport,
      'phone zero-result palette stays inside its viewport: ' + JSON.stringify(emptyMobileGeometry));
    const emptyMobile = await cdp.cdpCall('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(dir, 'command-palette-empty-mobile-390x844.png'), Buffer.from(emptyMobile.data, 'base64'));

    await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
      width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
    });
    await sleep(250);
    const emptyDesktopGeometry = await evalJsStrict(`(() => {
      const r = document.querySelector('.command-palette').getBoundingClientRect();
      return { left: r.left, right: r.right, viewport: window.innerWidth };
    })()`);
    assert.ok(emptyDesktopGeometry.left >= 0 && emptyDesktopGeometry.right <= emptyDesktopGeometry.viewport,
      'desktop zero-result palette stays inside its viewport: ' + JSON.stringify(emptyDesktopGeometry));
    const emptyDesktop = await cdp.cdpCall('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(dir, 'command-palette-empty-desktop-1440x900.png'), Buffer.from(emptyDesktop.data, 'base64'));
    await cdp.cdpCall('Emulation.clearDeviceMetricsOverride', {});
    fs.writeFileSync(path.join(dir, 'palette-contract.json'), JSON.stringify({
      revision: process.env.OBSIDIAN_PALETTE_HEAD_SHA ?? null,
      viewports: ['1440x900', '390x844'],
      results: paletteVisual,
      zeroResults: {
        viewports: ['1440x900', '390x844'],
        ...emptyStateVisual,
        mobileGeometry: emptyMobileGeometry,
        desktopGeometry: emptyDesktopGeometry,
      },
    }, null, 2) + '\\n');
  }
  assert.equal(await typeIntoInput('[data-testid="command-palette-input"]', 'tự động'), true, 'typing in the palette');
  await waitFor(
    `(() => { const items = [...document.querySelectorAll('.palette-item-label')].map((el) => el.textContent); return items.some((t) => t.includes('Tự động')); })()`,
    10_000,
    'palette to filter to Automations',
  );
  assert.equal(await dispatchKey('[data-testid="command-palette-input"]', 'Enter'), true, 'pressing Enter in the palette');
  await waitFor(
    `!document.querySelector('[data-testid="command-palette"]') && document.body.textContent.includes('Tự động hoá')`,
    15_000,
    'palette to close and Automations view to open',
  );

  // --- Palette: Ctrl+K → bot name → Enter jumps to its chat. ---
  assert.equal(await dispatchKey(null, 'k', { ctrlKey: true }), true, 'dispatching Ctrl+K again');
  await waitFor(`!!document.querySelector('[data-testid="command-palette"]')`, 10_000, 'palette to reopen');
  assert.equal(await typeIntoInput('[data-testid="command-palette-input"]', 'mẫu'), true, 'typing the bot name');
  await waitFor(
    `[...document.querySelectorAll('.palette-item-label')].some((el) => el.textContent.includes('Trợ lý mẫu'))`,
    10_000,
    'palette to show the sample bot',
  );
  assert.equal(await dispatchKey('[data-testid="command-palette-input"]', 'Enter'), true, 'pressing Enter on the bot row');
  await waitFor(
    `!document.querySelector('[data-testid="command-palette"]') && !!document.querySelector('.chat-input textarea')`,
    15_000,
    'palette to close and chat to show',
  );

  // --- Palette: Esc closes it. ---
  assert.equal(await dispatchKey(null, 'k', { ctrlKey: true }), true, 'dispatching Ctrl+K a third time');
  await waitFor(`!!document.querySelector('[data-testid="command-palette"]')`, 10_000, 'palette to open a third time');
  assert.equal(await dispatchKey('[data-testid="command-palette-input"]', 'Escape'), true, 'pressing Esc in the palette');
  await waitFor(`!document.querySelector('[data-testid="command-palette"]')`, 10_000, 'palette to close on Esc');

  // Quick Find must work from the expanded workspace sidebar and its icon rail.
  await openAndCloseQuickFindFromSidebar('expanded sidebar');
  assert.equal(
    await evalJsStrict(`(() => {
      const button = document.querySelector('[data-testid="sidebar-collapse-toggle"]');
      if (!button) return false;
      button.click();
      return true;
    })()`),
    true,
    'collapsing the sidebar before the icon-rail Quick Find check',
  );
  await waitFor(
    `document.querySelector('[data-testid="sidebar-collapse-toggle"]')?.getAttribute('aria-expanded') === 'false'`,
    10_000,
    'sidebar collapses to its icon rail',
  );
  await openAndCloseQuickFindFromSidebar('collapsed sidebar');
  assert.equal(
    await evalJsStrict(`(() => {
      const button = document.querySelector('[data-testid="sidebar-collapse-toggle"]');
      if (!button) return false;
      button.click();
      return true;
    })()`),
    true,
    'expanding the sidebar after the icon-rail Quick Find check',
  );
  await waitFor(
    `document.querySelector('[data-testid="sidebar-collapse-toggle"]')?.getAttribute('aria-expanded') === 'true'`,
    10_000,
    'sidebar returns to its expanded state',
  );

  // --- Palette slash insert: a second bot with a real command seeded in
  // its explicit workspace; pick /hello in the palette, the composer
  // must get `/hello `. (The seam is the new externalInsert path — the
  // composer popup already proved slash insertion in the UI-6 smoke;
  // this proves the palette path.)
  const slashCmdDir = path.join(slashWs, '.open-bot', 'commands');  fs.mkdirSync(slashCmdDir, { recursive: true });
  fs.writeFileSync(
    path.join(slashCmdDir, 'hello.md'),
    '# Say hello in Vietnamese\n\nSay hello to the user in Vietnamese, warmly and briefly.\n',
  );
  const slashBot = await evalJsStrict(
    `window.openBot.createBot({ name: 'Smoke Slash', providerId: 'ollama', model: 'qwen2.5:0.5b', workspaceDir: ${JSON.stringify(slashWs)}, systemPrompt: 'You are a test bot.' })`,
  );
  assert.ok(slashBot?.id, 'creating the slash bot via IPC');
  await waitFor(
    `[...document.querySelectorAll('[data-testid="bot-row"]')].some((el) => el.textContent.includes('Smoke Slash'))`,
    15_000,
    'slash bot to appear in the sidebar',
  );
  assert.equal(
    await evalJsStrict(`(() => { const b = document.querySelector('button[title="Smoke Slash"]'); if (!b) return false; b.click(); return true; })()`),
    true,
    'selecting the slash bot in the sidebar',
  );
  await waitFor(`!!document.querySelector('.chat-input textarea')`, 15_000, 'chat to show for the slash bot');
  assert.equal(await dispatchKey(null, 'k', { ctrlKey: true }), true, 'dispatching Ctrl+K for the slash pick');
  await waitFor(`!!document.querySelector('[data-testid="command-palette"]')`, 10_000, 'palette to open for the slash pick');
  assert.equal(await typeIntoInput('[data-testid="command-palette-input"]', '/hello'), true, 'typing /hello in the palette');
  // v0.94b — root cause of the cluster flake (measured, not guessed):
  // the /hello row only appears once the palette's `slash:list` IPC
  // returns, and that call creates the slash bot's runtime first
  // (main.ts `getOrCreateRuntime(bot)` — the bot never ran before).
  // That cold runtime creation is CPU-bound and stretches hard under
  // load: probe /tmp/probe94-ui13.mjs, no-warm (the palette's own call
  // is the cold one, exactly like this test): the row took 31.2s /
  // 23.8s / 27.9s under hog load 6.6–26.5, while EVERY other step in
  // the file measured ≤808ms under the same load; the direct
  // `listSlashCommands` IPC measured 2.4s solo, 18.1–19.9s at load
  // 7–12. The renderer stayed responsive the whole time (polls
  // 2–165ms) — the app is healthy, the 10s deadline was just shorter
  // than the cold IPC. 60s is ~1.9x the worst measured 31.2s (same
  // 1.7–1.9x rule as threads-ui5 v0.93c: 17.0s → 30s); no other
  // deadline in this file moves.
  await waitFor(
    `[...document.querySelectorAll('.palette-item-label')].some((el) => el.textContent === '/hello')`,
    60_000,
    'palette to show the /hello command from the registry',
  );
  assert.equal(await dispatchKey('[data-testid="command-palette-input"]', 'Enter'), true, 'Enter on the /hello row');
  await waitFor(
    `!document.querySelector('[data-testid="command-palette"]') && document.querySelector('.chat-input textarea')?.value === '/hello '`,
    15_000,
    'palette to close and composer to contain "/hello "',
  );
  // Clear the composer for the sections below.
  await evalJsStrict(`(() => {
    const ta = document.querySelector('.chat-input textarea');
    if (!ta) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    setter.call(ta, '');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);

  // --- Cron builder: Automations → cron trigger → builder + summary. ---
  assert.equal(
    await evalJsStrict(`(() => { const b = document.querySelector('[data-workspace-nav="automations"]'); if (!b) return false; b.click(); return true; })()`),
    true,
    'opening Automations from persistent workspace navigation',
  );
  await waitFor(`!!document.querySelector('#automation-trigger')`, 15_000, 'Automations form');
  assert.equal(await setSelect('#automation-trigger', 'cron'), true, 'choosing the cron trigger');
  await waitFor(`!!document.querySelector('[data-testid="cron-builder"]')`, 10_000, 'cron builder to appear');
  const defaultSummary = await evalJsStrict(`document.querySelector('[data-testid="cron-summary"]')?.textContent ?? ''`);
  assert.ok(
    defaultSummary.includes('Thứ 2') && defaultSummary.includes('09:00'),
    `default cron summary must read as weekdays 09:00, got ${JSON.stringify(defaultSummary)}`,
  );
  assert.equal(await clickButtonByText('Mỗi giờ'), true, 'clicking the hourly preset');
  await waitFor(
    `document.querySelector('#automation-cron')?.value === '0 * * * *'`,
    10_000,
    'hourly preset to compose 0 * * * *',
  );
  const hourlySummary = await evalJsStrict(`document.querySelector('[data-testid="cron-summary"]')?.textContent ?? ''`);
  assert.ok(
    hourlySummary.includes('Mỗi giờ'),
    `hourly summary must say so, got ${JSON.stringify(hourlySummary)}`,
  );

  // --- BotForm modal focus: exact Edit opener, closed disclosure, keyboard trap and fallback. ---
  // Edit closes its sidebar disclosure while the modal is open. The modal
  // owns the original trigger and reopens its disclosure before focus restore.
  const openBotEdit = () => evalJsStrict(`(() => {
    const row = [...document.querySelectorAll('[data-testid="bot-row"]')].find((el) => el.textContent.includes('Trợ lý mẫu'));
    const details = row?.querySelector('details.workspace-agent-actions');
    const menu = details?.querySelector('summary[data-testid="bot-actions"]');
    if (!row || !details || !menu) return false;
    if (!details.open) menu.click();
    const button = row.querySelector('button[title="Sửa bot"]');
    if (!button || button.disabled) return false;
    button.focus();
    button.click();
    return true;
  })()`);
  assert.equal(await openBotEdit(), true, 'opening the sample bot form for focus coverage');
  await waitFor(`!!document.querySelector('[data-testid="bot-form-dialog"]')`, 10_000, 'BotForm dialog to open');
  assert.equal(await evalJsStrict(`(() => {
    const dialog = document.querySelector('[data-testid="bot-form-dialog"]');
    return dialog?.getAttribute('role') === 'dialog' &&
      dialog.getAttribute('aria-modal') === 'true' &&
      dialog.getAttribute('aria-labelledby') === dialog.querySelector('h2')?.id;
  })()`), true, 'BotForm exposes a named modal dialog');
  await waitFor(`document.activeElement?.dataset.testid === 'bot-form-dialog'`, 10_000, 'initial focus to enter BotForm');
  const botActionsClosed = await evalJsStrict(`(() => {
    const row = [...document.querySelectorAll('[data-testid="bot-row"]')].find((el) => el.textContent.includes('Trợ lý mẫu'));
    return !row?.querySelector('details.workspace-agent-actions')?.open;
  })()`);
  assert.equal(botActionsClosed, true, 'the sidebar action disclosure closes while BotForm is open, avoiding a visible popover behind the dialog');
  if (process.env.SECONDARY_MODAL_EVIDENCE === '1') await captureSecondaryModalEvidence('BotForm', 'secondary-modal-bot-form');
  assert.equal(await evalJsStrict(`(() => {
    const dialog = document.querySelector('[data-testid="bot-form-dialog"]');
    const selector = 'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
    const items = [...dialog.querySelectorAll(selector)].filter((el) =>
      el.tabIndex >= 0 &&
      !el.matches(':disabled, [hidden], [aria-disabled="true"]') &&
      el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility === 'visible' &&
      !el.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]'),
    );
    if (items.length < 2) return false;
    items[items.length - 1].focus();
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    return document.activeElement === items[0];
  })()`), true, 'Tab from BotForm final control wraps to the first');
  assert.equal(await evalJsStrict(`(() => {
    const dialog = document.querySelector('[data-testid="bot-form-dialog"]');
    const selector = 'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
    const items = [...dialog.querySelectorAll(selector)].filter((el) =>
      el.tabIndex >= 0 &&
      !el.matches(':disabled, [hidden], [aria-disabled="true"]') &&
      el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility === 'visible' &&
      !el.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]'),
    );
    if (items.length < 2) return false;
    items[0].focus();
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    return document.activeElement === items[items.length - 1];
  })()`), true, 'Shift+Tab from BotForm first control wraps to the last');
  assert.equal(await dispatchKey(null, 'Escape'), true, 'closing BotForm with Escape');
  await waitFor(
    `!document.querySelector('[data-testid="bot-form-dialog"]') && document.activeElement?.getAttribute('title') === 'Sửa bot'`,
    10_000,
    'Escape restores focus to the exact BotForm opener',
  );
  assert.equal(await evalJsStrict(`(() => {
    const row = [...document.querySelectorAll('[data-testid="bot-row"]')].find((el) => el.textContent.includes('Trợ lý mẫu'));
    const disclosure = row?.querySelector('details.workspace-agent-actions');
    const button = row?.querySelector('button[title="Sửa bot"]');
    return disclosure?.open === true && document.activeElement === button;
  })()`), true, 'closing BotForm reopens the same action disclosure and restores focus to its exact Edit trigger');

  // A connected edit button can become disabled while the dialog is open.
  // The close path must choose the stable Create Bot fallback.
  assert.equal(await openBotEdit(), true, 'reopening BotForm for disabled-opener fallback');
  await waitFor(`!!document.querySelector('[data-testid="bot-form-dialog"]')`, 10_000, 'BotForm to reopen');
  assert.equal(await evalJsStrict(`(() => {
    const row = [...document.querySelectorAll('[data-testid="bot-row"]')]
      .find((el) => el.textContent.includes('Trợ lý mẫu'));
    const button = row?.querySelector('button[title="Sửa bot"]');
    if (!button) return false;
    button.disabled = true;
    return button.disabled;
  })()`), true, 'disabling the still-connected BotForm opener');
  assert.equal(await dispatchKey(null, 'Escape'), true, 'closing BotForm after its opener is disabled');
  await waitFor(
    `!document.querySelector('[data-testid="bot-form-dialog"]') && document.activeElement?.dataset.testid === 'workspace-new-agent'`,
    10_000,
    'BotForm falls back to the stable Sidebar Create Bot target',
  );
  assert.equal(await evalJsStrict(`(() => {
    const row = [...document.querySelectorAll('[data-testid="bot-row"]')]
      .find((el) => el.textContent.includes('Trợ lý mẫu'));
    const button = row?.querySelector('button[title="Sửa bot"]');
    if (!button) return false;
    button.disabled = false;
    return true;
  })()`), true, 'restoring the Edit Bot opener');

  // --- Bot colour: edit the sample bot, pick moss, avatar follows. ---
  assert.equal(await openBotEdit(), true, 'opening BotForm for color selection');
  await waitFor(
    `[...document.querySelectorAll('.modal [data-color]')].length === 8`,
    10_000,
    '8 colour swatches in the form',
  );
  assert.equal(
    await evalJsStrict(`(() => { const s = document.querySelector('.modal [data-color="#65724d"]'); if (!s) return false; s.click(); return true; })()`),
    true,
    'picking the moss swatch',
  );
  assert.equal(
    await evalJsStrict(`(() => { const b = [...document.querySelectorAll('.modal .btn')].find((el) => el.textContent.trim() === 'Lưu'); if (!b || b.disabled) return false; b.click(); return true; })()`),
    true,
    'saving the bot form',
  );
  await waitFor(
    `(() => { const av = document.querySelector('.workspace-agent-select[aria-current="true"] [data-testid="bot-avatar"]'); return av && getComputedStyle(av).backgroundColor === 'rgb(101, 114, 77)'; })()`,
    15_000,
    'sidebar avatar to turn moss (#65724d)',
  );
  const avatarLetter = await evalJsStrict(`document.querySelector('.workspace-agent-select[aria-current="true"] [data-testid="bot-avatar"]')?.textContent ?? ''`);
  assert.equal(avatarLetter, 'T', `avatar must show the bot initial, got ${JSON.stringify(avatarLetter)}`);
  // saveBot does not switch views (the edit started from Automations),
  // so jump back to chat first, then check the header avatar there.
  assert.equal(await dispatchKey(null, 'k', { ctrlKey: true }), true, 'dispatching Ctrl+K to go back to chat');
  await waitFor(`!!document.querySelector('[data-testid="command-palette"]')`, 10_000, 'palette to open for the way back');
  assert.equal(await typeIntoInput('[data-testid="command-palette-input"]', 'mẫu'), true, 'typing the bot name');
  await waitFor(
    `[...document.querySelectorAll('.palette-item-label')].some((el) => el.textContent.includes('Trợ lý mẫu'))`,
    10_000,
    'palette to show the sample bot',
  );
  assert.equal(await dispatchKey('[data-testid="command-palette-input"]', 'Enter'), true, 'Enter on the bot row');
  await waitFor(`!!document.querySelector('.chat-input textarea')`, 15_000, 'chat to show');
  assert.equal(
    await evalJsStrict(`(() => { const av = document.querySelector('.chat-header .bot-avatar'); return av ? getComputedStyle(av).backgroundColor : null; })()`),
    'rgb(101, 114, 77)',
    'chat header avatar must match the picked colour',
  );

  // --- Thread-delete modal: cancel, Escape, disabled opener and confirmed removal. ---
  const threadCountBefore = await evalJsStrict(`document.querySelectorAll('[data-testid="thread-row"]').length`);
  assert.equal(await evalJsStrict(`(() => { const b = document.querySelector('[data-testid="thread-new"]'); if (!b || b.disabled) return false; b.click(); return true; })()`), true, 'creating a fresh thread for delete-modal coverage');
  await waitFor(
    `document.querySelectorAll('[data-testid="thread-row"]').length > ${threadCountBefore} && [...document.querySelectorAll('[data-testid="thread-row"]')].some((row) => row.classList.contains('active'))`,
    15_000,
    'new thread to appear and become selected',
  );
  assert.equal(await evalJsStrict(`(() => {
    const row = [...document.querySelectorAll('[data-testid="thread-row"]')].find((item) => item.classList.contains('active'));
    const button = row?.querySelector('[data-testid="thread-delete"]');
    if (!button || button.disabled) return false;
    window.__ui176ThreadDeleteButton = button;
    button.focus();
    button.click();
    return true;
  })()`), true, 'opening deletion for the newly created thread');
  await waitFor(`!!document.querySelector('[data-testid="thread-delete-dialog"]')`, 10_000, 'thread-delete alertdialog to open');
  assert.equal(await evalJsStrict(`!document.querySelector('details.workspace-agent-actions[open]')`), true, 'thread delete dismisses any open bot actions disclosure');
  assert.equal(await evalJsStrict(`(() => {
    const dialog = document.querySelector('[data-testid="thread-delete-dialog"]');
    return dialog?.getAttribute('role') === 'alertdialog' &&
      dialog.getAttribute('aria-modal') === 'true' &&
      dialog.getAttribute('aria-labelledby') === dialog.querySelector('h2')?.id &&
      dialog.getAttribute('aria-describedby') === dialog.querySelector('p')?.id;
  })()`), true, 'thread-delete exposes a named and described alertdialog');
  await waitFor(`document.activeElement?.dataset.testid === 'thread-delete-cancel'`, 10_000, 'safe Cancel receives initial focus in thread-delete dialog');
  assert.equal(await evalJsStrict(`(() => {
    const dialog = document.querySelector('[data-testid="thread-delete-dialog"]');
    const title = dialog?.querySelector('h2');
    if (!dialog || !title) return false;
    const luminance = (value) => {
      const [r, g, b] = value.match(/[\\d.]+/g).map(Number).map((channel) => {
        const normalized = channel / 255;
        return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const foreground = luminance(getComputedStyle(title).color);
    const background = luminance(getComputedStyle(dialog).backgroundColor);
    const ratio = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    return ratio >= 4.5;
  })()`), true, 'thread-delete title meets 4.5:1 text contrast against its modal surface');
  if (process.env.SECONDARY_MODAL_EVIDENCE === '1') await captureSecondaryModalEvidence('ThreadDelete', 'secondary-modal-thread-delete');
  assert.equal(await evalJsStrict(`(() => {
    const dialog = document.querySelector('[data-testid="thread-delete-dialog"]');
    const items = [...dialog.querySelectorAll('button:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) =>
      el.tabIndex >= 0 && !el.matches(':disabled, [hidden], [aria-disabled="true"]') &&
      el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible' &&
      !el.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]'),
    );
    if (items.length !== 2) return false;
    items[1].focus();
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    return document.activeElement === items[0];
  })()`), true, 'Tab from Confirm wraps to Cancel');
  assert.equal(await evalJsStrict(`(() => {
    const dialog = document.querySelector('[data-testid="thread-delete-dialog"]');
    const items = [...dialog.querySelectorAll('button:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) =>
      el.tabIndex >= 0 && !el.matches(':disabled, [hidden], [aria-disabled="true"]') &&
      el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible' &&
      !el.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]'),
    );
    if (items.length !== 2) return false;
    items[0].focus();
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    return document.activeElement === items[1];
  })()`), true, 'Shift+Tab from Cancel wraps to Confirm');
  assert.equal(await dispatchKey(null, 'Escape'), true, 'closing thread-delete with Escape');
  await waitFor(
    `!document.querySelector('[data-testid="thread-delete-dialog"]') && document.activeElement === window.__ui176ThreadDeleteButton`,
    10_000,
    'Escape restores focus to the exact thread-delete opener',
  );

  // Cancel is a separate non-destructive close path.
  assert.equal(await evalJsStrict(`(() => { const b = window.__ui176ThreadDeleteButton; if (!b?.isConnected) return false; b.click(); return true; })()`), true, 'reopening thread-delete for Cancel');
  await waitFor(`!!document.querySelector('[data-testid="thread-delete-dialog"]')`, 10_000, 'thread-delete to reopen for Cancel');
  assert.equal(await evalJsStrict(`(() => { const b = document.querySelector('[data-testid="thread-delete-cancel"]'); if (!b) return false; b.click(); return true; })()`), true, 'clicking thread-delete Cancel');
  await waitFor(
    `!document.querySelector('[data-testid="thread-delete-dialog"]') && document.activeElement === window.__ui176ThreadDeleteButton`,
    10_000,
    'Cancel restores focus to the exact thread-delete opener',
  );

  // If the opener becomes unavailable, Escape must use the stable New Thread action.
  assert.equal(await evalJsStrict(`(() => { const b = window.__ui176ThreadDeleteButton; if (!b?.isConnected) return false; b.click(); return true; })()`), true, 'reopening thread-delete for disabled-opener fallback');
  await waitFor(`!!document.querySelector('[data-testid="thread-delete-dialog"]')`, 10_000, 'thread-delete to open for disabled-opener fallback');
  assert.equal(await evalJsStrict(`(() => { const b = window.__ui176ThreadDeleteButton; if (!b) return false; b.disabled = true; return b.disabled; })()`), true, 'disabling the still-connected thread-delete opener');
  assert.equal(await dispatchKey(null, 'Escape'), true, 'closing after thread-delete opener is disabled');
  await waitFor(
    `!document.querySelector('[data-testid="thread-delete-dialog"]') && document.activeElement?.dataset.testid === 'thread-new'`,
    10_000,
    'disabled thread-delete opener falls back to New Thread',
  );
  assert.equal(await evalJsStrict(`(() => { const b = window.__ui176ThreadDeleteButton; if (!b) return false; b.disabled = false; return true; })()`), true, 'restoring the thread-delete opener');

  // Confirm removes only the newly created thread and focuses New Thread,
  // because the opener is removed as part of the destructive action.
  assert.equal(await evalJsStrict(`(() => { const b = window.__ui176ThreadDeleteButton; if (!b?.isConnected) return false; b.click(); return true; })()`), true, 'reopening thread-delete for Confirm');
  await waitFor(`!!document.querySelector('[data-testid="thread-delete-dialog"]')`, 10_000, 'thread-delete to open for Confirm');
  assert.equal(await evalJsStrict(`(() => { const b = document.querySelector('[data-testid="thread-delete-confirm"]'); if (!b) return false; b.click(); return true; })()`), true, 'confirming the new thread deletion');
  await waitFor(
    `!document.querySelector('[data-testid="thread-delete-dialog"]') && !window.__ui176ThreadDeleteButton.isConnected && document.activeElement?.dataset.testid === 'thread-new'`,
    15_000,
    'confirmed thread is removed and focus falls back to New Thread',
  );

  // --- Delete-bot modal: Esc cancels (bot stays), confirm deletes. ---
  // Back to chat first (the bot row lives in the sidebar either way,
  // but the chat header proves which bot is selected).
  assert.equal(await dispatchKey(null, 'k', { ctrlKey: true }), true, 'dispatching Ctrl+K for the way back');
  await waitFor(`!!document.querySelector('[data-testid="command-palette"]')`, 10_000, 'palette for the way back');
  assert.equal(await typeIntoInput('[data-testid="command-palette-input"]', 'mẫu'), true, 'typing the bot name again');
  await waitFor(
    `[...document.querySelectorAll('.palette-item-label')].some((el) => el.textContent.includes('Trợ lý mẫu'))`,
    10_000,
    'palette to show the sample bot again',
  );
  assert.equal(await dispatchKey('[data-testid="command-palette-input"]', 'Enter'), true, 'Enter on the bot row');
  await waitFor(`!!document.querySelector('.chat-input textarea')`, 15_000, 'chat to show again');
  const openBotDelete = async () => {
    assert.equal(
      await cdp.ensureFocus(),
      true,
      'the Electron workbench has OS focus before opening delete confirmation',
    );
    return evalJsStrict(`(() => {
    const row = [...document.querySelectorAll('[data-testid="bot-row"]')].find((el) => el.textContent.includes('Trợ lý mẫu'));
    const details = row?.querySelector('details.workspace-agent-actions');
    const menu = details?.querySelector('summary[data-testid="bot-actions"]');
    if (!row || !details || !menu) return false;
    if (!details.open) menu.click();
    const button = row.querySelector('[data-testid="bot-delete-trigger"]');
    if (!button) return false;
    window.__ui13DeleteOpener = button;
    button.focus();
    const focused = document.activeElement === button;
    button.click();
    return focused && !details.open;
    })()`);
  };
  assert.equal(await openBotDelete(), true, 'clicking the bot delete button closes its action disclosure');
  await waitFor(`!!document.querySelector('[data-testid="delete-bot-modal"]')`, 10_000, 'delete modal to open');
  const modalText = await evalJsStrict(`document.querySelector('[data-testid="delete-bot-modal"]')?.textContent ?? ''`);
  assert.ok(modalText.includes('Trợ lý mẫu'), `modal must name the bot, got ${JSON.stringify(modalText)}`);
  assert.equal(await evalJsStrict(`(() => {
    const dialog = document.querySelector('[data-testid="delete-bot-modal"]');
    return dialog?.getAttribute('aria-modal') === 'true' &&
      dialog.getAttribute('aria-labelledby') === dialog.querySelector('h2')?.id &&
      dialog.getAttribute('aria-describedby') === dialog.querySelector('p')?.id;
  })()`), true, 'delete alertdialog has connected accessible name and description');
  await waitFor(`document.activeElement?.dataset.testid === 'delete-bot-cancel'`, 10_000, 'initial focus to enter Cancel');
  if (process.env.SECONDARY_MODAL_EVIDENCE === '1') await captureSecondaryModalEvidence('RootDelete', 'secondary-modal-root-delete');
  assert.equal(await evalJsStrict(`(() => {
    const confirm = document.querySelector('[data-testid="delete-bot-confirm"]');
    if (!confirm) return false;
    confirm.focus();
    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    event.preventDefault();
    window.dispatchEvent(event);
    return event.defaultPrevented && document.activeElement === confirm;
  })()`), true, 'a Tab event already prevented by an owner is left untouched');
  assert.equal(await evalJsStrict(`(() => {
    const dialog = document.querySelector('[data-testid="delete-bot-modal"]');
    const candidates = [...dialog.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]')]
      .filter((element) => element.tabIndex >= 0 &&
        !element.matches(':disabled, [hidden], [aria-disabled="true"]') &&
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility === 'visible' &&
        !element.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]'));
    const confirm = dialog?.querySelector('[data-testid="delete-bot-confirm"]');
    if (!confirm || candidates.length !== 2) return false;
    confirm.focus();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    return document.activeElement?.dataset.testid === 'delete-bot-cancel';
  })()`), true, 'Tab from Confirm wraps to Cancel using the production focus candidate rules');
  assert.equal(await evalJsStrict(`(() => {
    const dialog = document.querySelector('[data-testid="delete-bot-modal"]');
    const candidates = [...dialog.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]')]
      .filter((element) => element.tabIndex >= 0 &&
        !element.matches(':disabled, [hidden], [aria-disabled="true"]') &&
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility === 'visible' &&
        !element.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]'));
    const cancel = dialog?.querySelector('[data-testid="delete-bot-cancel"]');
    if (!cancel || candidates.length !== 2) return false;
    cancel.focus();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    return document.activeElement?.dataset.testid === 'delete-bot-confirm';
  })()`), true, 'Shift+Tab from Cancel wraps to Confirm using the production focus candidate rules');
  // The global Cmd/Ctrl+K layer can be opened above this confirmation. The
  // topmost Command Palette owns Tab; the underlying delete-dialog trap must
  // not steal focus while the palette is active.
  assert.equal(await dispatchKey(null, 'k', { ctrlKey: true }), true, 'opening the Command Palette above the delete modal');
  await waitFor(`!!document.querySelector('[data-testid="command-palette"]')`, 10_000, 'Command Palette to open above delete modal');
  await waitFor(`document.activeElement?.dataset.testid === 'command-palette-input'`, 10_000, 'focus to enter the topmost Command Palette');
  assert.equal(await evalJsStrict(`(() => {
    const input = document.querySelector('[data-testid="command-palette-input"]');
    if (!input) return false;
    input.focus();
    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    input.dispatchEvent(event);
    return event.defaultPrevented &&
      document.activeElement === input &&
      !!document.querySelector('[data-testid="delete-bot-modal"]');
  })()`), true, 'topmost palette consumes Tab without the underlying delete-modal trap moving focus');
  assert.equal(await dispatchKey('[data-testid="command-palette-input"]', 'Escape'), true, 'Escape closes the topmost Command Palette');
  await waitFor(
    `!document.querySelector('[data-testid="command-palette"]') && !!document.querySelector('[data-testid="delete-bot-modal"]') && document.activeElement?.dataset.testid === 'delete-bot-confirm'`,
    10_000,
    'closing the palette restores focus to the previous delete-dialog control without closing the underlying modal',
  );

  assert.equal(await dispatchKey(null, 'Escape'), true, 'pressing Esc with the modal open');
  await waitFor(`!document.querySelector('[data-testid="delete-bot-modal"]')`, 10_000, 'modal to close on Esc');
  assert.equal(await evalJsStrict(`document.activeElement === window.__ui13DeleteOpener`), true, 'Escape restores focus to the exact Delete trigger');
  assert.equal(
    await evalJsStrict(`document.body.textContent.includes('Trợ lý mẫu')`),
    true,
    'bot must still exist after Esc-cancel',
  );

  // Cancel is also non-destructive and restores focus.
  assert.equal(await openBotDelete(), true, 'reopening delete confirmation');
  await waitFor(`!!document.querySelector('[data-testid="delete-bot-modal"]')`, 10_000, 'delete modal to reopen for Cancel');
  assert.equal(await evalJsStrict(`document.activeElement?.dataset.testid === 'delete-bot-cancel'`), true, 'Cancel receives initial focus on reopen');
  assert.equal(await evalJsStrict(`(() => { const b = document.querySelector('[data-testid="delete-bot-cancel"]'); if (!b) return false; b.click(); return true; })()`), true, 'clicking Cancel');
  await waitFor(`!document.querySelector('[data-testid="delete-bot-modal"]')`, 10_000, 'modal to close on Cancel');
  assert.equal(await evalJsStrict(`document.activeElement === window.__ui13DeleteOpener`), true, 'Cancel restores focus to the Delete trigger');

  // A still-connected Delete opener can become unavailable while confirmation is open.
  // Closing must use the stable Sidebar action rather than focus the disabled button.
  assert.equal(await openBotDelete(), true, 'opening confirmation for disabled-opener fallback');
  await waitFor(`!!document.querySelector('[data-testid="delete-bot-modal"]')`, 10_000, 'delete modal to open for disabled-opener fallback');
  assert.equal(await evalJsStrict(`(() => { const row = [...document.querySelectorAll('[data-testid="bot-row"]')].find((el) => el.textContent.includes('Trợ lý mẫu')); const button = row?.querySelector('button[title="Xoá bot"]'); if (!button) return false; button.disabled = true; return button.disabled; })()`), true, 'disabling the still-connected opener');
  assert.equal(await dispatchKey(null, 'Escape'), true, 'closing confirmation after opener is disabled');
  await waitFor(`!document.querySelector('[data-testid="delete-bot-modal"]') && document.activeElement?.dataset.testid === 'workspace-new-agent'`, 10_000, 'focus fallback to the stable workbench New agent action');
  assert.equal(await evalJsStrict(`(() => { const row = [...document.querySelectorAll('[data-testid="bot-row"]')].find((el) => el.textContent.includes('Trợ lý mẫu')); const button = row?.querySelector('button[title="Xoá bot"]'); if (!button) return false; button.disabled = false; return true; })()`), true, 'restoring the Delete opener for the confirm scenario');

  // Confirm remains the only destructive path.
  assert.equal(await openBotDelete(), true, 'reopening delete confirmation for Confirm');
  await waitFor(`!!document.querySelector('[data-testid="delete-bot-modal"]')`, 10_000, 'delete modal to reopen for Confirm');
  assert.equal(
    await evalJsStrict(`(() => { const b = document.querySelector('[data-testid="delete-bot-confirm"]'); if (!b) return false; b.click(); return true; })()`),
    true,
    'confirming the delete',
  );
  await waitFor(
    `!document.querySelector('[data-testid="delete-bot-modal"]') && !document.body.textContent.includes('Trợ lý mẫu') && document.activeElement?.dataset.testid === 'workspace-new-agent'`,
    15_000,
    'bot to be gone and focus to move to the stable create action after confirm',
  );

  assert.deepEqual(pageExceptions, [], `no uncaught renderer exceptions (saw: ${pageExceptions.join(' | ')})`);
});
