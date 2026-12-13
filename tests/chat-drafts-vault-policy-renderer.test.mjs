/**
 * Real Electron regression for Vault-gated composer draft hydration.
 *
 * Uses an isolated profile and the real app IPC. A persisted draft and
 * sidebar preference are seeded, NO_STORAGE is enabled in the main
 * process, and the renderer is restarted. The old draft must not be
 * restored before the asynchronous Vault bootstrap completes. Typing
 * and changing the sidebar afterward must remain session-only.
 *
 * Run: xvfb-run -a node --test tests/chat-drafts-vault-policy-renderer.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const APP_DIR = path.join(REPO, 'apps', 'desktop');
const CDP_PORT = 11200 + (process.pid % 700);
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-vault-drafts-xdg-'));
const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-vault-drafts-workspace-'));

let child = null;
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];

function evalJs(expression) {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      reject(new Error('CDP websocket is not connected'));
      return;
    }
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP evaluation timed out: ${expression.slice(0, 120)}`));
    }, 15_000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP failed: ${message.error.message ?? JSON.stringify(message.error)}`));
      if (message.result?.exceptionDetails) {
        return reject(new Error(`renderer threw: ${JSON.stringify(message.result.exceptionDetails).slice(0, 700)}`));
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

function sendCdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      reject(new Error('CDP websocket is not connected'));
      return;
    }
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP ${method} timed out`));
    }, 15_000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP ${method}: ${message.error.message ?? JSON.stringify(message.error)}`));
      resolve(message.result);
    });
    ws.send(JSON.stringify({ id, method, params }));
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
        pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1000));
        return;
      }
      if (message.id && pending.has(message.id)) {
        const settle = pending.get(message.id);
        pending.delete(message.id);
        settle(message);
      }
    };
  });
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  while (Date.now() < deadline) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      const page = targets.find((target) => target.type === 'page' && target.url.includes('index.html'));
      if (page) {
        pageUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // Electron has not opened its DevTools endpoint yet.
    }
    await sleep(500);
  }
  assert.ok(pageUrl, `main renderer target did not appear within ${CDP_DEADLINE_MS / 1000}s`);
  await attachWs(pageUrl);
  await sendCdp('Runtime.enable');
  await waitFor(`document.getElementById('root')?.children.length > 0`, 30_000, 'App root to mount');
}

function launchApp() {
  child = spawn(ELECTRON, ['.', '--no-sandbox', `--remote-debugging-port=${CDP_PORT}`], {
    cwd: APP_DIR,
    env: {
      ...process.env,
      XDG_CONFIG_HOME: profileDir,
      ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      NODE_ENV: 'test',
      OPENBOT_VAULT_ALLOW_LOCAL_FALLBACK: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => {});
  return connectCdp();
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let lastValue = null;
  while (Date.now() < deadline) {
    try {
      lastValue = await evalJs(expression);
      if (lastValue) return lastValue;
    } catch {
      // Renderer may be navigating or React may be committing.
    }
    await sleep(200);
  }
  throw new Error(`timed out waiting for ${label}; last value: ${JSON.stringify(lastValue)}`);
}

async function reloadApp() {
  await sendCdp('Page.reload', { ignoreCache: true });
  await sleep(500);
  if (ws) {
    try { ws.close(); } catch { /* navigation may already have closed it */ }
    ws = null;
  }
  pending.clear();
  await connectCdp();
}

function waitForProcessExit(processRef, timeoutMs) {
  if (processRef.exitCode !== null || processRef.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      processRef.off('exit', onExit);
      resolve(false);
    }, timeoutMs);
    processRef.once('exit', onExit);
    // Cover an exit observed between the first state check and listener setup.
    if (processRef.exitCode !== null || processRef.signalCode !== null) onExit();
  });
}

async function quitApp() {
  if (ws) {
    try { ws.close(); } catch { /* already closed */ }
    ws = null;
  }
  pending.clear();
  if (!child) return;
  const processRef = child;
  child = null;
  if (processRef.exitCode !== null || processRef.signalCode !== null) return;
  processRef.kill('SIGTERM');
  if (await waitForProcessExit(processRef, 10_000)) return;
  processRef.kill('SIGKILL');
  const forceExited = await waitForProcessExit(processRef, 10_000);
  assert.equal(forceExited, true, 'Electron process must exit after SIGKILL during teardown');
}

async function selectBot(name) {
  await waitFor(
    `[...document.querySelectorAll('[data-testid="bot-row"]')].some((row) => row.textContent.includes(${JSON.stringify(name)}))`,
    15_000,
    'created bot to appear in sidebar',
  );
  const selected = await evalJs(`(() => {
    const button = [...document.querySelectorAll('button[title]')].find((item) => item.getAttribute('title') === ${JSON.stringify(name)});
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert.equal(selected, true, 'selecting the test bot');
  await waitFor(`!!document.querySelector('.chat-input textarea')`, 15_000, 'chat composer for selected bot');
}

test.before(async () => {
  if (!hasDisplay) return;
  assert.ok(fs.existsSync(ELECTRON), `Electron binary not found at ${ELECTRON}`);
  await launchApp();
});

test.after(async () => {
  try {
    await quitApp();
  } finally {
    for (const dir of [profileDir, workspaceDir]) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    assert.equal(pageExceptions.length, 0, `renderer exceptions: ${pageExceptions.slice(0, 3).join('\\n')}`);
  }
});

test('renderer: NO_STORAGE never hydrates or rewrites persisted composer drafts', { skip: !hasDisplay }, async () => {
  const botName = 'Vault Gate Runtime';
  const created = await evalJs(`window.openBot.createBot({
    name: ${JSON.stringify(botName)},
    providerId: 'ollama',
    model: 'qwen2.5:0.5b',
    workspaceDir: ${JSON.stringify(workspaceDir)},
    systemPrompt: 'You are a local test bot.'
  })`);
  assert.ok(created?.id, 'creating a test bot through the real app IPC');
  await selectBot(botName);

  const vaultBefore = await evalJs('window.openBot.getVaultNoStorage()');
  assert.deepEqual(vaultBefore, { enabled: false, pendingSecrets: 0 }, 'fresh profile starts with NO_STORAGE disabled');

  const seed = {
    'open-bot:ui-layout': {
      schemaVersion: 1,
      scope: 'client-persisted',
      accountSensitive: false,
      value: { sidebarCollapsed: true },
    },
    'open-bot:composer-drafts': {
      schemaVersion: 1,
      scope: 'client-persisted',
      accountSensitive: true,
      value: {
        'stale-draft-id': {
          id: 'stale-draft-id',
          value: { botId: created.id, text: 'stale persisted draft must not reappear' },
          updatedAt: '2026-12-13T00:00:00.000Z',
        },
      },
    },
  };
  const seeded = await evalJs(`(() => {
    const values = ${JSON.stringify(seed)};
    for (const [key, value] of Object.entries(values)) localStorage.setItem(key, JSON.stringify(value));
    return Object.keys(values).every((key) => localStorage.getItem(key) !== null);
  })()`);
  assert.equal(seeded, true, 'seeding versioned client-persisted envelopes');

  // Normal Vault mode must still restore a valid persisted draft.
  await reloadApp();
  await selectBot(botName);
  await waitFor(
    `document.querySelector('.chat-input textarea')?.value === 'stale persisted draft must not reappear'`,
    10_000,
    'saved composer draft to hydrate after normal Vault verification',
  );
  const normalMode = await evalJs(`({
    layout: localStorage.getItem('open-bot:ui-layout'),
    drafts: localStorage.getItem('open-bot:composer-drafts'),
    input: document.querySelector('.chat-input textarea')?.value ?? null
  })`);
  assert.notEqual(normalMode.layout, null, 'normal Vault mode retains the sidebar preference');
  assert.notEqual(normalMode.drafts, null, 'normal Vault mode retains persisted composer drafts');
  assert.equal(normalMode.input, 'stale persisted draft must not reappear');

  assert.deepEqual(await evalJs('window.openBot.setVaultNoStorage(true)'), { enabled: true, pendingSecrets: 0 });
  await reloadApp();
  await selectBot(botName);

  const postBootstrap = await evalJs(`(() => ({
    layout: localStorage.getItem('open-bot:ui-layout'),
    drafts: localStorage.getItem('open-bot:composer-drafts'),
    input: document.querySelector('.chat-input textarea')?.value ?? null
  }))()`);
  assert.equal(postBootstrap.layout, null, 'NO_STORAGE clears the persisted sidebar preference');
  assert.equal(postBootstrap.drafts, null, 'NO_STORAGE clears persisted composer drafts');
  assert.equal(postBootstrap.input, '', 'stale persisted draft is not hydrated into the live composer');

  await evalJs(`document.querySelector('[data-testid="sidebar-collapse-toggle"]')?.click()`);
  await waitFor(
    `document.querySelector('[data-testid="sidebar-collapse-toggle"]')?.getAttribute('aria-expanded') === 'false'`,
    10_000,
    'sidebar to collapse in session',
  );
  const layoutAfterToggle = await evalJs(`localStorage.getItem('open-bot:ui-layout')`);
  assert.equal(layoutAfterToggle, null, 'sidebar preference remains session-only while NO_STORAGE is active');

  const typed = 'draft typed only in the current session';
  await evalJs(`document.querySelector('.chat-input textarea')?.focus()`);
  await sendCdp('Input.insertText', { text: typed });
  await waitFor(
    `document.querySelector('.chat-input textarea')?.value === ${JSON.stringify(typed)}`,
    10_000,
    'new composer text to appear',
  );
  const draftAfterTyping = await evalJs(`localStorage.getItem('open-bot:composer-drafts')`);
  assert.equal(draftAfterTyping, null, 'typing does not recreate the persisted draft store');
  const visibleInput = await evalJs(`document.querySelector('.chat-input textarea')?.value ?? null`);
  assert.equal(visibleInput, typed, 'the user can still type while the draft remains session-only');
});

test('renderer: composer edits made before Vault verification are reconciled after persistence is allowed', () => {
  const source = fs.readFileSync(
    path.join(APP_DIR, 'src', 'renderer', 'components', 'ChatView.tsx'),
    'utf8',
  );
  const start = source.indexOf('// Do not read persisted drafts while the Vault policy is unknown or active.');
  const end = source.indexOf('// --- voice state ---', start);
  assert.ok(start >= 0 && end > start, 'composer draft hydration effect must remain identifiable');
  const hydration = source.slice(start, end);
  const lockedGuard = hydration.indexOf('if (!draftsHydrationReady || !draftsPersistenceAllowed) {');
  const hydratedMarker = hydration.indexOf('hydratedDraftBotRef.current = bot.id;');
  assert.ok(lockedGuard >= 0 && hydratedMarker > lockedGuard,
    'the one-time hydration marker must only be set after policy verification');
  assert.match(hydration.slice(lockedGuard, hydratedMarker), /hydratedDraftBotRef\.current = null;/,
    'a Vault lock must re-arm reconciliation for a later verified OFF transition');
  assert.match(hydration, /const matchingDrafts = composerDraftsStore\.list\(\)\.filter/);
  assert.match(hydration, /inputTouchedRef\.current \|\| currentInput\.trim\(\)/);
  assert.match(hydration, /composerDraftsStore\.update\(/,
    'text typed before Vault verification must replace an existing saved draft');
  assert.match(hydration, /composerDraftsStore\.create\(/,
    'text typed before Vault verification must become the active saved draft when none exists');
  assert.match(hydration, /composerDraftsStore\.remove\(/,
    'stale duplicate drafts and drafts explicitly cleared during bootstrap must be removed');
});


test('renderer source: Vault lock gates composer draft writes and send-time deletion', () => {
  const source = fs.readFileSync(
    path.join(APP_DIR, 'src', 'renderer', 'components', 'ChatView.tsx'),
    'utf8',
  );
  const sendStart = source.indexOf('  const send = () => {');
  const inputStart = source.indexOf('  const onInputChange = (value: string) => {');
  const inputEnd = source.indexOf('  // --- v0.60 (UI-6): autocomplete', inputStart);
  assert.ok(sendStart >= 0 && inputStart > sendStart && inputEnd > inputStart,
    'composer send and save handlers must remain identifiable');
  const sendHandler = source.slice(sendStart, inputStart);
  const inputHandler = source.slice(inputStart, inputEnd);
  assert.match(
    sendHandler,
    /if \(draftsHydrationReady && draftsPersistenceAllowed && draftIdRef\.current\)/,
    'sending must not touch persisted draft storage while Vault policy is locked or unknown',
  );
  assert.match(
    inputHandler,
    /if \(!bot \|\| !draftsHydrationReady \|\| !draftsPersistenceAllowed\) return;/,
    'typing and clearing the composer must remain session-only while Vault persistence is disallowed',
  );
  assert.match(
    source,
    /hydratedDraftBotRef\.current = null;\s*draftIdRef\.current = null;\s*return;/,
    'locking persistence must drop the stale persisted-draft handle before later composer events',
  );
});
