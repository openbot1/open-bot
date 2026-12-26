/**
 * UI tests for v0.95d4 — profile + long-term memory.
 *
 * Part A (no display needed): i18n parity — every profile.* and memory.*
 * key exists with a non-empty string in all 6 locales, and the key
 * sets match exactly; the two new components only use keys that
 * exist; preload exposes the profile/memory API; main registers the
 * IPC channels.
 *
 * Part B (real Electron renderer under xvfb, mocked `window.openBot`
 * — see tests/fixtures/memory-v095d4-harness.tsx): MemoryView lists
 * memories + status, search filters, inline edit saves, two-step
 * delete removes the row, export calls the mock; ProfileSection
 * loads the profile and saves a patch.
 *
 * Fails on any uncaught renderer exception.
 * Skips the renderer part when there is no DISPLAY — same convention
 * as the other smoke tests.
 *
 * Run: xvfb-run -a node --test tests/memory-ui-v095d4.test.mjs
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
import { readDevToolsPort } from '../scripts/ci/read-devtools-active-port.mjs';
import { processGroupExists, signalAppProcessTree as signalHarnessProcessTree, waitForExit, waitForProcessGroupExit } from './process-tree.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const JS_TIMEOUT_MS = 15000;

const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-memory-ui-v095d4-'));
const bundlePath = path.join(tmpDir, 'bundle.js');
const cdpUserDataDir = path.join(tmpDir, 'electron-profile');

let child = null;
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];
let childSpawnError = null;
let childExit = null;
let childStderr = '';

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
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  let cdpPort = null;
  let lastTargets = [];
  let lastFetchError = null;

  while (Date.now() < deadline) {
    if (childSpawnError || childExit) break;
    try {
      if (cdpPort === null) cdpPort = readDevToolsPort(cdpUserDataDir);
      if (cdpPort === null) {
        lastFetchError = 'DevToolsActivePort not published yet';
      } else {
        const response = await fetch('http://127.0.0.1:' + cdpPort + '/json/list');
        if (!response.ok) {
          lastFetchError = 'HTTP ' + response.status;
        } else {
          const list = await response.json();
          lastTargets = Array.isArray(list)
            ? list.slice(0, 8).map((target) => ({ type: target.type, url: target.url }))
            : [];
          const main = Array.isArray(list)
            ? list.find((target) => target.type === 'page' && target.url.includes('harness.html'))
            : null;
          if (main) { pageUrl = main.webSocketDebuggerUrl; break; }
        }
      }
    } catch (error) {
      if (error?.message?.includes('invalid DevToolsActivePort') || error?.message?.includes('invalid DevTools port')) {
        throw error;
      }
      lastFetchError = error.name + ': ' + error.message;
    }
    await sleep(500);
  }

  if (!pageUrl) {
    const exit = childExit ? JSON.stringify(childExit) : 'still-running';
    const stderrTail = childStderr.trim().slice(-3000) || '<empty>';
    throw new Error(
      'CDP page target (harness.html) did not appear in ' + (CDP_DEADLINE_MS / 1000) + 's; ' +
      'port=' + (cdpPort ?? 'not-published') + '; pid=' + (child?.pid ?? 'unknown') + '; ' +
      'spawnError=' + (childSpawnError ?? 'none') + '; exit=' + exit + '; ' +
      'lastFetchError=' + (lastFetchError ?? 'none') + '; ' +
      'targets=' + JSON.stringify(lastTargets) + '; stderrTail=' + stderrTail,
    );
  }

  await attachWs(pageUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
  const mountDeadline = Date.now() + 30_000;
  while (Date.now() < mountDeadline) {
    const ok = await evalJs(`typeof window.__mountMemory === 'function' && typeof window.__mountProfile === 'function'`);
    if (ok) return;
    await sleep(500);
  }
  throw new Error('harness did not expose __mountMemory/__mountProfile within 30s');
}
async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-v095d4-harness', private: true, version: '0.0.0', main: 'main.js',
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
<title>MemoryView/ProfileSection v0.95d4 harness</title>
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'memory-v095d4-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  fs.mkdirSync(cdpUserDataDir, { recursive: true });
  fs.rmSync(path.join(cdpUserDataDir, 'DevToolsActivePort'), { force: true });
  childSpawnError = null;
  childExit = null;
  childStderr = '';
  child = spawn(ELECTRON, [
    tmpDir,
    '--no-sandbox',
    '--remote-debugging-port=0',
    '--user-data-dir=' + cdpUserDataDir,
  ], {
    cwd: tmpDir,
    detached: process.platform !== 'win32',
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.once('error', (error) => {
    childSpawnError = error.name + ': ' + error.message;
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

async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  for (const [id, handler] of pending) {
    handler({ error: { message: 'CDP session closed during Memory UI teardown (' + id + ')' } });
  }
  pending.clear();
  if (!child) return;
  const proc = child;
  child = null;
  const pid = proc.pid;
  signalHarnessProcessTree(proc, 'SIGTERM');
  let [leaderExited, groupExited] = await Promise.all([
    waitForExit(proc, 5_000),
    waitForProcessGroupExit(pid, 5_000),
  ]);
  if (!leaderExited || !groupExited) {
    signalHarnessProcessTree(proc, 'SIGKILL');
    [leaderExited, groupExited] = await Promise.all([
      waitForExit(proc, 5_000),
      waitForProcessGroupExit(pid, 5_000),
    ]);
  }
  if (!leaderExited || !groupExited) {
    throw new Error('Memory UI Electron process tree did not exit after SIGTERM/SIGKILL; ' +
      'pid=' + (pid ?? 'unknown') + '; leaderExitCode=' + proc.exitCode +
      '; leaderSignal=' + proc.signalCode + '; groupStillExists=' + processGroupExists(pid));
  }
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
const clickTestId = (testId) => `(() => { const b = document.querySelector('[data-testid="${testId}"]'); if (!b || b.disabled) return false; b.click(); return true; })()`;
const setInput = (selector, value) => `(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  if (!el) return false;
  const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  return true;
})()`;

// ---------------------------------------------------------------------------
// Part A: i18n parity + wiring (no display needed)
// ---------------------------------------------------------------------------

const LOCALES = ['vi', 'en', 'zh', 'ja', 'es', 'fr'];
function loadLocale(code) {
  return JSON.parse(fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/i18n/locales', `${code}.json`), 'utf-8'));
}

test('i18n: profile.*/memory.*/sidebar.memory — đủ 6 locale, key set khớp, không rỗng', () => {
  const dicts = LOCALES.map(loadLocale);
  const keys = Object.keys(dicts[0]).filter(
    (k) => k.startsWith('profile.') || k.startsWith('memory.') || k === 'sidebar.memory',
  );
  assert.ok(keys.length >= 50, `expected >= 50 new keys, got ${keys.length}`);
  for (let i = 1; i < dicts.length; i++) {
    for (const key of keys) {
      assert.ok(
        typeof dicts[i][key] === 'string' && dicts[i][key].trim() !== '',
        `locale ${LOCALES[i]} thiếu key ${key} (hoặc rỗng)`,
      );
    }
    const extra = Object.keys(dicts[i]).filter(
      (k) => (k.startsWith('profile.') || k.startsWith('memory.') || k === 'sidebar.memory') && !keys.includes(k),
    );
    assert.deepEqual(extra, [], `locale ${LOCALES[i]} có key thừa: ${extra.join(', ')}`);
  }
});

test('i18n: MemoryView/ProfileSection chỉ dùng key đã có trong vi.json', () => {
  const vi = loadLocale('vi');
  const sources = ['MemoryView.tsx', 'ProfileSection.tsx'].map((f) =>
    fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components', f), 'utf-8'),
  ).join('\n');
  const used = new Set([...sources.matchAll(/t\('([a-z]+\.[a-zA-Z]+)'/g)].map((m) => m[1]));
  assert.ok(used.size > 20, `expected > 20 t() keys, got ${used.size}`);
  for (const key of used) {
    assert.ok(typeof vi[key] === 'string', `component dùng key i18n chưa có: ${key}`);
  }
});

test('wiring: preload expose đủ 7 API profile/memory, main đăng ký đủ 7 kênh IPC', () => {
  const preload = fs.readFileSync(path.join(REPO, 'apps/desktop/src/main/preload.ts'), 'utf-8');
  for (const api of ['getUserProfile', 'updateUserProfile', 'listMemories', 'updateMemory', 'deleteMemory', 'exportMemories', 'getMemoryStatus']) {
    assert.ok(preload.includes(api), `preload thiếu ${api}`);
  }
  const main = fs.readFileSync(path.join(REPO, 'apps/desktop/src/main/main.ts'), 'utf-8');
  for (const channel of ['profile:get', 'profile:update', 'memory:list', 'memory:update', 'memory:delete', 'memory:export', 'memory:status']) {
    assert.ok(main.includes(`'${channel}'`), `main thiếu IPC ${channel}`);
  }
});

// ---------------------------------------------------------------------------
// Part A.5: Memory-specific theme contrast contract (no display needed)
// ---------------------------------------------------------------------------

test('a11y: Memory workspace Paper secondary text meets WCAG AA on app surfaces', () => {
  const memoryCss = fs.readFileSync(
    path.join(REPO, 'apps/desktop/src/renderer/components/MemoryView.css'),
    'utf-8',
  );
  const globalCss = fs.readFileSync(
    path.join(REPO, 'apps/desktop/src/renderer/styles.css'),
    'utf-8',
  );
  const workspaceRule = memoryCss.match(
    /:root\[data-theme="paper"\]\s+\.memory-workspace\s*\{([^}]*)\}/,
  );
  assert.ok(workspaceRule, 'Memory workspace overrides Paper secondary text');
  const foreground = workspaceRule[1].match(/--text-dim\s*:\s*(#[0-9a-f]{6})/i)?.[1];
  assert.ok(foreground, 'Paper workspace rule declares its muted text color');

  const paperTheme = globalCss.match(/:root\[data-theme="paper"\]\s*\{([^}]*)\}/);
  assert.ok(paperTheme, 'Paper theme tokens exist');
  const luminance = (hex) => {
    const channels = [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255);
    const linear = channels.map((value) => value <= 0.04045
      ? value / 12.92
      : ((value + 0.055) / 1.055) ** 2.4);
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  };
  const foregroundLuminance = luminance(foreground);
  for (const surface of ['--bg', '--bg-chat', '--bg-panel']) {
    const background = paperTheme[1].match(new RegExp(`${surface}\\s*:\\s*(#[0-9a-f]{6})`, 'i'))?.[1];
    assert.ok(background, `Paper theme declares ${surface}`);
    const backgroundLuminance = luminance(background);
    const ratio = (Math.max(foregroundLuminance, backgroundLuminance) + 0.05)
      / (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
    assert.ok(ratio >= 4.5, `Paper Memory secondary text contrast on ${surface} is ${ratio.toFixed(2)}:1`);
  }
});

// ---------------------------------------------------------------------------
// Part B: real renderer (needs DISPLAY)
// ---------------------------------------------------------------------------

test.before(async () => {
  if (!hasDisplay) return;
  await launchHarness();
});

test.after(async () => {
  let teardownComplete = false;
  try {
    await quitApp();
    teardownComplete = true;
  } finally {
    if (teardownComplete) fs.rmSync(tmpDir, { recursive: true, force: true });
    else console.error('[Memory UI Electron] preserving temporary profile because process-tree teardown did not complete: ' + tmpDir);
  }
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\\n')}`);
});
test('renderer: MemoryView — liệt kê + status, tìm kiếm lọc, sửa inline, xoá 2 bước, xuất JSON', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMemory()`), true, 'mounting MemoryView ok');
  await waitFor(bodyHas('Trí nhớ dài hạn'), 10_000, 'MemoryView title');
  await waitFor(bodyHas('sở thích ăn uống'), 10_000, 'shared memory row');
  assert.equal(await evalJs(bodyHas('đang làm open-bot')), true, 'bot memory row');
  assert.equal(await evalJs(bodyHas('2 memory')), true, 'status shows total 2');
  assert.equal(await evalJs(bodyHas('1 đã embed')), true, 'status shows embedded 1');
  // Tìm kiếm lọc còn 1 dòng.
  assert.equal(await evalJs(setInput('[data-testid="memory-search"]', 'phở')), true, 'typing search');
  assert.equal(await evalJs(clickTestId('memory-search-btn')), true, 'clicking search');
  await waitFor(`document.querySelectorAll('[data-testid^="memory-row-"]').length === 1`, 10_000, 'search filters to 1 row');
  assert.equal(await evalJs(bodyHas('đang làm open-bot')), false, 'non-matching row filtered out');
  // Xoá bộ lọc rồi sửa inline mem-1.
  assert.equal(await evalJs(setInput('[data-testid="memory-search"]', '')), true, 'clearing search');
  assert.equal(await evalJs(clickTestId('memory-search-btn')), true, 're-listing');
  await waitFor(`document.querySelectorAll('[data-testid^="memory-row-"]').length === 2`, 10_000, 'both rows back');
  assert.equal(await evalJs(clickTestId('memory-edit-mem-1')), true, 'clicking edit');
  await waitFor("document.activeElement?.getAttribute('data-testid') === 'memory-edit-value-mem-1'", 3000, 'editing focuses the memory value editor');
  assert.equal(await evalJs(setInput('[data-testid="memory-edit-value-mem-1"]', 'thích phở gà')), true, 'editing value');
  assert.equal(await evalJs(clickTestId('memory-save-mem-1')), true, 'clicking save');
  await waitFor(bodyHas('Đã cập nhật memory.'), 10_000, 'update notice');
  assert.equal(await evalJs(bodyHas('thích phở gà')), true, 'edited value renders');
  assert.equal(await evalJs(`window.__memoryCalls.memoryUpdates.length`), 1, 'one update call recorded');
  // Xoá mem-2: bấm xoá lần 1 chỉ hiện xác nhận, chưa xoá.
  assert.equal(await evalJs(clickTestId('memory-delete-mem-2')), true, 'clicking delete (step 1)');
  await waitFor(bodyHas('Xoá thật?'), 10_000, 'delete confirm appears');
  assert.equal(await evalJs(`document.querySelector('[data-testid="memory-row-mem-2"]') !== null`), true, 'row still there before confirm');
  assert.equal(await evalJs(clickTestId('memory-delete-confirm-mem-2')), true, 'confirming delete');
  await waitFor(bodyHas('Đã xoá memory.'), 10_000, 'delete notice');
  assert.equal(await evalJs(`document.querySelector('[data-testid="memory-row-mem-2"]') === null`), true, 'row gone after delete');
  assert.deepEqual(await evalJs(`window.__memoryCalls.memoryDeletes`), ['mem-2'], 'delete recorded once');
  // Xuất JSON: mock ghi nhận, blob URL được tạo (không mở hộp thoại download).
  assert.equal(await evalJs(clickTestId('memory-export')), true, 'clicking export');
  await waitFor(bodyHas('Đã xuất file JSON.'), 10_000, 'export notice');
  assert.equal(await evalJs(`window.__memoryCalls.exports.length`), 1, 'one export call recorded');
  assert.equal(await evalJs(`window.__memoryCalls.blobUrls.length`), 1, 'blob URL created for download');
});

test('renderer: a pending delete is single-flight and disables confirmation until the host settles', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMemory()`), true, 'mounting MemoryView');
  await waitFor(bodyHas('Trí nhớ dài hạn'), 10_000, 'MemoryView title');
  await waitFor(bodyHas('đang làm open-bot'), 10_000, 'memory row');

  assert.equal(await evalJs(`window.__deferNextMemoryDelete()`), undefined, 'defer the next delete response');
  assert.equal(await evalJs(clickTestId('memory-delete-mem-2')), true, 'open delete confirmation');
  await waitFor(bodyHas('Xoá thật?'), 5_000, 'delete confirmation');
  assert.equal(await evalJs(clickTestId('memory-delete-confirm-mem-2')), true, 'submit delete');
  await waitFor(`window.__memoryCalls.memoryDeletes.length === 1`, 5_000, 'host delete request starts');
  assert.equal(await evalJs(`document.querySelector('[data-testid="memory-delete-confirm-mem-2"]')?.disabled`), true, 'confirmation is disabled while delete is pending');
  assert.equal(await evalJs(`document.querySelector('[data-testid="memory-row-mem-2"]')?.getAttribute('aria-busy')`), 'true', 'the row exposes its pending state');
  assert.equal(await evalJs(`window.__memoryCalls.memoryDeletes.length`), 1, 'only one host delete was sent');

  assert.equal(await evalJs(`window.__resolvePendingMemoryDelete()`), true, 'resolve the host delete');
  await waitFor(bodyHas('Đã xoá memory.'), 5_000, 'delete success notice');
  assert.equal(await evalJs(`document.querySelector('[data-testid="memory-row-mem-2"]') === null`), true, 'deleted row is removed');
  assert.equal(await evalJs(`window.__memoryCalls.memoryDeletes.length`), 1, 'delete remains single-flight through completion');
  assert.equal(await evalJs(`window.__memoryCalls.pendingDeleteResolutions`), 1, 'one host delete response resolved');
});

test('renderer: late Memory mutations from bot A cannot overwrite bot B after switching', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMemory()`), true, 'mounting MemoryView');
  await waitFor(bodyHas('Trí nhớ dài hạn'), 10_000, 'MemoryView title');
  await waitFor(bodyHas('đang làm open-bot'), 10_000, 'bot A memory row');

  assert.equal(await evalJs(`window.__deferNextMemoryUpdate()`), undefined, 'defer next update response');
  assert.equal(await evalJs(clickTestId('memory-edit-mem-2')), true, 'start editing bot A row');
  await waitFor("document.activeElement?.getAttribute('data-testid') === 'memory-edit-value-mem-2'", 3_000, 'bot A editor receives focus');
  assert.equal(await evalJs(setInput('[data-testid="memory-edit-value-mem-2"]', 'updated only by bot A')), true);
  assert.equal(await evalJs(clickTestId('memory-save-mem-2')), true, 'start async save on bot A');
  await waitFor(`window.__memoryCalls.memoryUpdates.length === 1`, 5_000, 'bot A save request reached the host');
  assert.equal(await evalJs(`document.querySelector('[data-testid="memory-save-mem-2"]')?.disabled`), true, 'save button is disabled while the host mutation is pending');
  assert.equal(await evalJs(`document.querySelector('[data-testid="memory-edit-value-mem-2"]')?.disabled`), true, 'value editor is disabled while the save is pending');
  assert.equal(await evalJs(`document.querySelector('[data-testid="memory-edit-tags-mem-2"]')?.disabled`), true, 'tags editor is disabled while the save is pending');
  assert.equal(await evalJs(`window.__memoryCalls.memoryUpdates.length`), 1, 'a pending save is not submitted twice');
  assert.equal(await evalJs(`window.__memoryCalls.memoryUpdates[0].botId`), 'bot-a');

  assert.equal(await evalJs(`window.__selectMemoryBot('bot-b')`), true, 'switch to bot B and hide bot A rows/status before paint');
  await waitFor(bodyHas('ghi chú bot B'), 5_000, 'bot B memory row loaded');
  await waitFor(`document.querySelector('[data-testid="memory-row-mem-2"]') === null`, 5_000, 'bot A row is not shown in bot B');
  assert.equal(await evalJs(`document.querySelector('[data-testid="memory-edit-value-mem-2"]') === null`), true, 'bot A editor is cleared on switch');

  assert.equal(await evalJs(`window.__resolvePendingMemoryUpdate()`), true, 'resolve the old bot A request');
  await waitFor(`window.__memoryCalls.pendingUpdateResolutions === 1`, 5_000, 'deferred bot A host response completed');
  await waitFor(`document.querySelector('[data-testid="memory-row-mem-3"]') !== null`, 3_000, 'bot B row remains mounted after stale response');
  assert.equal(await evalJs(bodyHas('nội dung riêng bot B')), true, 'bot B content remains visible');
  assert.equal(await evalJs(bodyHas('updated only by bot A')), false, 'bot A result does not leak into bot B');
  assert.equal(await evalJs(bodyHas('Đã cập nhật memory.')), false, 'stale bot A success is not announced in bot B');
  assert.equal(await evalJs(bodyHas('Không tìm thấy memory.')), false, 'stale bot A error is not shown in bot B');
});

test('renderer: late bot-A save does not close a new editor after A → B → A', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMemory()`), true, 'mounting MemoryView');
  await waitFor(bodyHas('Trí nhớ dài hạn'), 10_000, 'MemoryView title');
  await waitFor(bodyHas('đang làm open-bot'), 10_000, 'bot A memory row');

  assert.equal(await evalJs(`window.__deferNextMemoryUpdate()`), undefined, 'defer bot A save');
  assert.equal(await evalJs(clickTestId('memory-edit-mem-2')), true, 'edit bot A memory');
  await waitFor("document.activeElement?.getAttribute('data-testid') === 'memory-edit-value-mem-2'", 3_000, 'bot A editor focused');
  assert.equal(await evalJs(setInput('[data-testid="memory-edit-value-mem-2"]', 'late save from bot A')), true);
  assert.equal(await evalJs(clickTestId('memory-save-mem-2')), true, 'start pending save');
  await waitFor(`window.__memoryCalls.memoryUpdates.length === 1`, 5_000, 'pending save reached host');

  assert.equal(await evalJs(`window.__selectMemoryBot('bot-b')`), true, 'switch A → B');
  await waitFor(bodyHas('ghi chú bot B'), 5_000, 'bot B loaded');
  assert.equal(await evalJs(`window.__selectMemoryBot('bot-a')`), true, 'switch B → A');
  await waitFor(`document.querySelector('[data-testid="memory-row-mem-2"]') !== null`, 5_000, 'bot A loaded again');

  assert.equal(await evalJs(clickTestId('memory-edit-mem-1')), true, 'start editing a different shared memory');
  await waitFor("document.activeElement?.getAttribute('data-testid') === 'memory-edit-value-mem-1'", 3_000, 'new editor focused');
  assert.equal(await evalJs(`window.__resolvePendingMemoryUpdate()`), true, 'settle the old bot A save');
  await waitFor(bodyHas('late save from bot A'), 5_000, 'saved bot A row refreshes');

  assert.equal(
    await evalJs(`document.querySelector('[data-testid="memory-edit-value-mem-1"]') !== null`),
    true,
    'late save for mem-2 must not close the new mem-1 editor',
  );
});

test('renderer: late bot-A delete does not close a new confirmation after A → B → A', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMemory()`), true, 'mounting MemoryView');
  await waitFor(bodyHas('Trí nhớ dài hạn'), 10_000, 'MemoryView title');
  await waitFor(bodyHas('đang làm open-bot'), 10_000, 'bot A memory row');

  assert.equal(await evalJs(`window.__deferNextMemoryDelete()`), undefined, 'defer bot A delete');
  assert.equal(await evalJs(clickTestId('memory-delete-mem-2')), true, 'open bot A delete confirmation');
  await waitFor(bodyHas('Xoá thật?'), 5_000, 'bot A delete confirmation');
  assert.equal(await evalJs(clickTestId('memory-delete-confirm-mem-2')), true, 'start pending delete');
  await waitFor(`window.__memoryCalls.memoryDeletes.length === 1`, 5_000, 'pending delete reached host');

  assert.equal(await evalJs(`window.__selectMemoryBot('bot-b')`), true, 'switch A → B');
  await waitFor(bodyHas('ghi chú bot B'), 5_000, 'bot B loaded');
  assert.equal(await evalJs(`window.__selectMemoryBot('bot-a')`), true, 'switch B → A');
  await waitFor(`document.querySelector('[data-testid="memory-row-mem-2"]') !== null`, 5_000, 'bot A loaded again');

  assert.equal(await evalJs(clickTestId('memory-delete-mem-1')), true, 'open confirmation for a different shared memory');
  await waitFor(`document.querySelector('[data-testid="memory-delete-confirm-mem-1"]') !== null`, 5_000, 'new delete confirmation is visible');
  assert.equal(await evalJs(`window.__resolvePendingMemoryDelete()`), true, 'settle the old bot A delete');
  await waitFor(`document.querySelector('[data-testid="memory-row-mem-2"]') === null`, 5_000, 'old delete completes for mem-2');

  assert.equal(
    await evalJs(`document.querySelector('[data-testid="memory-delete-confirm-mem-1"]') !== null`),
    true,
    'late delete for mem-2 must not dismiss the new mem-1 confirmation',
  );
});

test('renderer: a failed bot-B load never re-exposes bot-A memory', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMemory()`), true, 'mounting MemoryView');
  await waitFor(bodyHas('Trí nhớ dài hạn'), 10_000, 'MemoryView title');
  await waitFor(bodyHas('đang làm open-bot'), 10_000, 'bot A memory row');

  assert.equal(await evalJs(`window.__failNextMemoryList()`), undefined, 'inject bot B list failure');
  assert.equal(await evalJs(`window.__selectMemoryBot('bot-b')`), true, 'switch to bot B');
  await waitFor(bodyHas('Bot B memory load failed.'), 5_000, 'bot B load failure');

  assert.equal(await evalJs(`document.querySelector('[data-testid="memory-row-mem-2"]') === null`), true, 'bot A row stays hidden after bot B load fails');
  assert.equal(await evalJs(`document.querySelector('[data-testid="memory-list"]') === null`), true, 'stale memory list is not rendered');
  assert.equal(await evalJs(`document.querySelector('[data-testid="memory-status"]') === null`), true, 'stale bot A status is not rendered');
  assert.equal(await evalJs(bodyHas('đang làm open-bot')), false, 'bot A memory content is not shown in bot B');
});

test('renderer: MemoryView groups — four areas preserve all destinations and scoped ARIA tab behavior', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMemory()`), true, 'mounting MemoryView');
  await waitFor(bodyHas('Trí nhớ dài hạn'), 10_000, 'MemoryView title');
  assert.equal(await evalJs(`document.querySelector('[data-testid="memory-tabs"]')?.getAttribute('role')`), 'tablist');
  assert.equal(await evalJs(`document.querySelectorAll('[data-testid^="memory-tab-"]').length`), 14, 'all 14 existing destinations remain mounted');
  assert.equal(await evalJs(`document.querySelectorAll('[data-testid="memory-group-navigation"] button').length`), 4, 'four named memory areas are available');
  assert.equal(await evalJs(`[...document.querySelectorAll('[data-testid="memory-group-navigation"] button')].filter((button) => button.getAttribute('aria-pressed') === 'true').length`), 1, 'exactly one memory area is active');
  assert.equal(await evalJs(`[...document.querySelectorAll('[data-testid="memory-tabs"] [role="tab"]')].filter((tab) => !tab.hidden).length`), 3, 'Core exposes only its three relevant destinations');
  assert.equal(await evalJs(`document.getElementById('memory-tab-panel')?.getAttribute('aria-labelledby')`), 'memory-tab-memories');

  const press = (tabId, key) => evalJs(`(() => {
    const tab = document.getElementById('${tabId}');
    if (!tab || tab.hidden) return false;
    tab.focus();
    tab.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true }));
    return true;
  })()`);
  const selected = (tabId) => `document.activeElement?.id === '${tabId}' &&
    document.getElementById('${tabId}')?.getAttribute('aria-selected') === 'true' &&
    document.getElementById('${tabId}')?.tabIndex === 0 &&
    document.querySelectorAll('[role="tab"][aria-selected="true"]').length === 1`;
  const currentTab = (tabId) => `document.getElementById('${tabId}')?.getAttribute('aria-selected') === 'true' &&
    document.getElementById('${tabId}')?.tabIndex === 0 &&
    document.querySelectorAll('[role="tab"][aria-selected="true"]').length === 1`;
  const chooseGroup = async (groupId, expectedTabs) => {
    assert.equal(await evalJs(`(() => { const button = document.querySelector('[data-testid="memory-group-${groupId}"]'); if (!button) return false; button.click(); return true; })()`), true, groupId + ' group is selectable');
    await waitFor(`document.querySelector('[data-testid="memory-group-${groupId}"]')?.getAttribute('aria-pressed') === 'true'`, 5_000, groupId + ' group becomes active');
    await waitFor(`[...document.querySelectorAll('[data-testid="memory-tabs"] [role="tab"]')].filter((tab) => !tab.hidden).length === ${expectedTabs}`, 5_000, groupId + ' exposes only its destinations');
  };

  assert.equal(await press('memory-tab-memories', 'ArrowRight'), true);
  await waitFor(selected('memory-tab-blocks'), 5_000, 'Core ArrowRight selects and focuses the next tab');
  assert.equal(await evalJs(`document.getElementById('memory-tab-panel')?.getAttribute('aria-labelledby')`), 'memory-tab-blocks');
  assert.equal(await press('memory-tab-blocks', 'ArrowLeft'), true);
  await waitFor(currentTab('memory-tab-memories'), 5_000, 'Core ArrowLeft returns to the previous tab');

  await chooseGroup('history', 3);
  await waitFor(currentTab('memory-tab-verbatim'), 5_000, 'History selects its first destination');
  assert.equal(await press('memory-tab-notes', 'Home'), true);
  await waitFor(selected('memory-tab-verbatim'), 5_000, 'History Home moves to the first tab');
  assert.equal(await press('memory-tab-verbatim', 'End'), true);
  await waitFor(selected('memory-tab-timeline'), 5_000, 'History End moves to the final tab');

  await chooseGroup('advanced', 4);
  await waitFor(currentTab('memory-tab-letta'), 5_000, 'Advanced selects its first destination');
  assert.equal(await press('memory-tab-v11', 'End'), true);
  await waitFor(selected('memory-tab-v11-panel'), 5_000, 'Advanced End moves to its final tab');
  assert.equal(await press('memory-tab-v11-panel', 'ArrowRight'), true);
  await waitFor(selected('memory-tab-letta'), 5_000, 'Advanced ArrowRight wraps within the active group');
  assert.equal(await press('memory-tab-letta', 'ArrowLeft'), true);
  await waitFor(selected('memory-tab-v11-panel'), 5_000, 'Advanced ArrowLeft wraps within the active group');

  await chooseGroup('structure', 4);
  await waitFor(currentTab('memory-tab-graph'), 5_000, 'Structure selects its first destination');
  assert.equal(await press('memory-tab-graph', 'ArrowRight'), true);
  await waitFor(selected('memory-tab-v2'), 5_000, 'Structure keyboard navigation stays inside the active group');

  await chooseGroup('core', 3);
  await waitFor(currentTab('memory-tab-memories'), 5_000, 'returning to Core restores the canonical default destination');
});

test('renderer: ProfileSection — tải hồ sơ, đổi cách xưng hô, lưu xong báo đã lưu', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountProfile()`), true, 'mounting ProfileSection ok');
  await waitFor(bodyHas('Hồ sơ của bạn'), 10_000, 'ProfileSection title');
  await waitFor(`!!document.querySelector('[data-testid="profile-display-name"]') && !!document.querySelector('[data-testid="profile-address-form"]')`, 10_000, 'profile fields to finish loading');
  assert.equal(await evalJs(`document.querySelector('[data-testid="profile-display-name"]').value`), 'Huy', 'display name loaded');
  assert.equal(await evalJs(`document.querySelector('[data-testid="profile-address-form"]').value`), 'bạn', 'address form loaded');
  assert.equal(await evalJs(bodyHas('Chỉ lưu trên máy này')), true, 'local-only note shown');
  assert.equal(await evalJs(setInput('[data-testid="profile-address-form"]', 'anh')), true, 'changing address form');
  assert.equal(await evalJs(clickTestId('profile-save')), true, 'clicking save');
  await waitFor(bodyHas('Đã lưu hồ sơ.'), 10_000, 'save notice');
  assert.equal(await evalJs(`window.__memoryCalls.profileUpdates.length`), 1, 'one profile update recorded');
  assert.equal(await evalJs(`window.__memoryCalls.profileUpdates[0].addressForm`), 'anh', 'patch carries new address form');
});


test('renderer: late bot-A export is cancelled after switching to bot B', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMemory()`), true, 'mounting MemoryView');
  await waitFor(bodyHas('Trí nhớ dài hạn'), 10_000, 'MemoryView title');
  await waitFor(bodyHas('đang làm open-bot'), 10_000, 'bot A memory row');

  assert.equal(await evalJs(`window.__deferNextMemoryExport()`), undefined, 'defer export response');
  assert.equal(await evalJs(clickTestId('memory-export')), true, 'start bot A export');
  await waitFor(`window.__memoryCalls.exports.length === 1`, 5_000, 'bot A export reaches host');
  assert.equal(await evalJs(`window.__memoryCalls.exports[0]`), 'bot-a', 'export captures bot A');

  assert.equal(await evalJs(`window.__selectMemoryBot('bot-b')`), true, 'switch to bot B before export settles');
  await waitFor(bodyHas('ghi chú bot B'), 5_000, 'bot B memory row loaded');
  assert.equal(await evalJs(`window.__resolvePendingMemoryExport()`), true, 'resolve stale bot A export');
  await waitFor(`window.__memoryCalls.pendingExportResolutions === 1`, 5_000, 'host export response settled');
  await sleep(150);
  assert.equal(await evalJs(`window.__memoryCalls.blobUrls.length`), 0, 'stale export must not create a download');
  assert.equal(await evalJs(bodyHas('Đã xuất file JSON.')), false, 'stale export must not announce success in bot B');
});

test('renderer: pending export performs no DOM side effect after MemoryView unmount', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs(`window.__mountMemory()`), true, 'mounting MemoryView');
  await waitFor(bodyHas('Trí nhớ dài hạn'), 10_000, 'MemoryView title');
  await waitFor(bodyHas('đang làm open-bot'), 10_000, 'memory row');

  assert.equal(await evalJs(`window.__deferNextMemoryExport()`), undefined, 'defer export response');
  assert.equal(await evalJs(clickTestId('memory-export')), true, 'start export');
  await waitFor(`window.__memoryCalls.exports.length === 1`, 5_000, 'export reaches host');
  assert.equal(await evalJs(`window.__unmountMemory()`), true, 'unmount MemoryView while export is pending');
  assert.equal(await evalJs(`document.querySelector('.memory-workspace') === null`), true, 'MemoryView DOM is removed');

  assert.equal(await evalJs(`window.__resolvePendingMemoryExport()`), true, 'resolve export after unmount');
  await waitFor(`window.__memoryCalls.pendingExportResolutions === 1`, 5_000, 'host export response settles');
  await sleep(150);
  assert.equal(await evalJs(`window.__memoryCalls.blobUrls.length`), 0, 'unmounted view must not create a download');
});
