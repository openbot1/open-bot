/**
 * Renderer test for v0.86c — CanvasView: list a bot's canvases, open
 * one to view its blocks (markdown render, code as text, html in a
 * sandboxed iframe that never runs scripts), delete with confirm,
 * and the empty state.
 *
 * Mounts the real CanvasView in a REAL Electron renderer (Chromium)
 * under xvfb, with a mocked `window.openBot` (see
 * tests/fixtures/canvas-view-v086c-harness.tsx):
 *   loaded:     2 canvases; open c1 shows the markdown heading +
 *               the code block; open c2 shows the sandboxed html
 *               iframe (the <script> inside must NOT run — the
 *               test fails on any uncaught renderer exception);
 *               copy shows "Đã sao chép."; delete removes c2.
 *   empty:      no canvases -> the empty message, no crash.
 *   load-fails: listCanvases rejects -> the load error, no crash.
 *
 * Fails on any uncaught renderer exception.
 * Skips when there is no DISPLAY — same convention as the other
 * smoke tests.
 *
 * Run: xvfb-run -a node --test tests/canvas-view-v086c-renderer.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { signalAppProcessTree, waitForExit, waitForProcessGroupExit } from './process-tree.mjs';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';
import { readDevToolsPort } from './cdp-active-port.mjs';
import { createCdpHarness } from './cdp-wait.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');

const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-canvas-view-v086c-'));
const bundlePath = path.join(tmpDir, 'bundle.js');
const cdpUserDataDir = path.join(tmpDir, 'electron-cdp-profile');

let child = null;
let childSpawnError = null;
let childExit = null;
let childStderr = '';
let cdpPort = null;
let ws = null;
const pageExceptions = [];

// v0.94b: shared CDP harness (tests/cdp-wait.mjs). This renderer's
// direct assertions use a 15s busy-evaluate ceiling under full-shard load;
// waitFor still caps each poll by its remaining step deadline. EVAL_BUSY
// remains a retry sentinel, never a pass. ensureFocus() protects clipboard.
const cdp = createCdpHarness((text) => ws.send(text), { evaluateTimeoutMs: 15_000 });
const { evalJs, evalJsStrict, waitFor } = cdp;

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
  // Chromium assigns a unique port for each isolated user-data profile.
  // A PID-derived fixed port can collide with other Electron renderer tests
  // running concurrently in the eight-shard full suite.
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  let lastTargets = [];
  let lastFetchError = null;
  while (Date.now() < deadline) {
    if (childSpawnError || childExit) break;
    const port = cdpPort ?? readDevToolsPort(cdpUserDataDir);
    if (port === null) {
      lastFetchError = 'DevToolsActivePort not published yet';
    } else {
      cdpPort = port;
      try {
        const response = await fetch('http://127.0.0.1:' + port + '/json/list');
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
      } catch (error) {
        lastFetchError = error.name + ': ' + error.message;
      }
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
  cdp.send('Runtime.enable');
  await waitFor(`typeof window.__mountCanvas === 'function'`, 30_000, 'harness to expose __mountCanvas');
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-v086c-harness', private: true, version: '0.0.0', main: 'main.js',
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
<title>CanvasView v0.86c harness</title>
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');
  // esbuild resolves './markdown' (imported by Markdown.tsx) to
  // Markdown.tsx itself on case-insensitive lookup (.tsx wins over
  // .ts), while the real Vite build resolves it to markdown.ts.
  // Pin the import to the lowercase module for the harness bundle.
  const markdownAlias = {
    name: 'canvas-v086c-markdown-lowercase',
    setup(b) {
      b.onResolve({ filter: /^\.\/markdown$/ }, (args) => {
        if (args.importer.endsWith('Markdown.tsx')) {
          return {
            path: path.join(
              REPO, 'apps', 'desktop', 'src', 'renderer', 'components', 'markdown.ts',
            ),
          };
        }
        return undefined;
      });
    },
  };
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'canvas-view-v086c-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
    plugins: [markdownAlias],
  });
  fs.mkdirSync(cdpUserDataDir, { recursive: true });
  fs.rmSync(path.join(cdpUserDataDir, 'DevToolsActivePort'), { force: true });
  childSpawnError = null;
  childExit = null;
  childStderr = '';
  cdpPort = null;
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
  cdp.clearPending();
  if (!child) return;
  const proc = child;
  child = null;
  const pid = proc.pid;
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
      throw new Error('Canvas Electron process tree did not exit after SIGTERM/SIGKILL; ' +
        'pid=' + (pid ?? 'unknown') + '; leaderExitCode=' + proc.exitCode +
        '; leaderSignal=' + proc.signalCode);
    }
  }
}

const bodyHas = (text) => `document.body.textContent.includes(${JSON.stringify(text)})`;
const clickTestId = (testId) => `(() => { const el = document.querySelector('[data-testid=${JSON.stringify(testId)}]'); if (!el || el.disabled) return false; el.click(); return true; })()`;

/**
 * v0.94b — the copy notice has two outcomes, and the test must tell
 * them apart: 'ok' (clipboard.writeText succeeded, "Đã sao chép."),
 * 'error' (it rejected — the app shows "Không sao chép được."), or
 * 'timeout' (no notice at all). The old waitFor for the success text
 * alone could not distinguish "focus lost" from "app slow", so a
 * focus failure read as a 10s timeout. Polls with the shared evalJs,
 * so a slow evaluate is a retry, not a failure.
 */
async function waitForCopyNotice(timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // Non-strict on purpose: a slow evaluate here is "retry", and the
    // loop's own 10s deadline is the failure condition.
    const notice = await evalJs(`(() => { const b = document.body.textContent; if (b.includes('Đã sao chép')) return 'ok'; if (b.includes('Không sao chép được')) return 'error'; return ''; })()`);
    if (notice === 'ok' || notice === 'error') return notice;
    await sleep(300);
  }
  return 'timeout';
}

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
    else console.error('[canvas Electron] preserving temporary profile because process-group teardown did not complete: ' + tmpDir);
  }
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\\n')}`);
});

test('renderer: list shows both canvases, opening c1 renders markdown + code', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJsStrict(`window.__mountCanvas('loaded')`), true, 'mounting CanvasView loaded');
  await waitFor(bodyHas('Ghi chú tuần'), 10_000, 'canvas list to load');
  assert.equal(await evalJsStrict(bodyHas('Trang HTML')), true, 'second canvas listed too');
  assert.equal(await evalJsStrict(clickTestId('canvas-open-c1')), true, 'clicking open on c1');
  await waitFor(`!!document.querySelector('[data-testid="canvas-content"]')`, 10_000, 'canvas content to open');
  await waitFor(bodyHas('Kế hoạch'), 10_000, 'markdown block to render');
  assert.equal(await evalJsStrict(bodyHas('console.log(1);')), true, 'code block shown as text');
  assert.equal(
    await evalJsStrict(`document.querySelector('[data-testid="canvas-code-block"]')?.textContent.includes('console.log(1);')`),
    true,
    'code block is a <pre>, not executed markup',
  );
});

test('renderer: opening c2 shows the html in a sandboxed iframe (script never runs)', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJsStrict(`window.__mountCanvas('loaded')`), true, 'mounting CanvasView loaded');
  await waitFor(bodyHas('Trang HTML'), 10_000, 'canvas list to load');
  assert.equal(await evalJsStrict(clickTestId('canvas-open-c2')), true, 'clicking open on c2');
  await waitFor(`!!document.querySelector('[data-testid="canvas-html-preview"]')`, 10_000, 'html preview iframe to appear');
  const sandbox = await evalJsStrict(`document.querySelector('[data-testid="canvas-html-preview"]').getAttribute('sandbox')`);
  assert.equal(sandbox, '', 'iframe sandbox is empty (no scripts, no same-origin)');
  const srcDoc = await evalJsStrict(`document.querySelector('[data-testid="canvas-html-preview"]').getAttribute('srcdoc')`);
  assert.ok(srcDoc.includes('<h1>Xin chào</h1>'), 'iframe carries the canvas html');
  // Give the srcDoc a moment to parse: the <script> inside would run
  // synchronously while parsing if the sandbox let it, and its only
  // job is to set a flag on the parent window.
  await sleep(1500);
  assert.equal(
    await evalJsStrict(`window.__canvasPwned`),
    undefined,
    'the <script> inside the canvas html never ran',
  );
  // The frame itself must be opaque-origin — contentDocument is null
  // for a cross-origin frame (or access throws SecurityError) — or,
  // if the embedder can still read it, it must show the rendered h1.
  // Either way the sandbox held and the script had no effect.
  const probe = await evalJsStrict(`(() => {
    try {
      const d = document.querySelector('[data-testid="canvas-html-preview"]').contentDocument;
      if (!d) return 'null';
      return 'readable:' + (d.body ? d.body.textContent.slice(0, 30) : 'no-body');
    } catch (e) { return 'threw:' + e.name; }
  })()`);
  assert.ok(
    probe === 'null' || probe.startsWith('threw:SecurityError') || probe.includes('Xin chào'),
    `sandboxed iframe is opaque or renders the html (got: ${probe})`,
  );
});

test('renderer: copy shows the copied notice and delete removes the canvas', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJsStrict(`window.__mountCanvas('loaded')`), true, 'mounting CanvasView loaded');
  await waitFor(bodyHas('Ghi chú tuần'), 10_000, 'canvas list to load');
  assert.equal(await evalJsStrict(clickTestId('canvas-open-c1')), true, 'clicking open on c1');
  await waitFor(`!!document.querySelector('[data-testid="canvas-content"]')`, 10_000, 'canvas content to open');
  // v0.94b — root cause of the cluster flake (measured, not guessed):
  // `navigator.clipboard.writeText` rejects when the document has no
  // X focus, and the app then shows "Không sao chép được." instead of
  // "Đã sao chép.". Focus probe (FOCUS_STEAL, other Electron windows
  // stealing X focus): focused → "Đã sao chép." in 4–218ms; unfocused
  // → "Không sao chép được." in 8–81ms (clipboard-write permission
  // stayed `granted` — pure focus, not permission). The copy itself is
  // fast, so no deadline fixes this: take focus first
  // (Page.bringToFront — `window.focus()` does NOT restore X focus
  // under xvfb, measured), then click. One bounded retry covers the
  // race where another window takes focus between bringToFront and the
  // click; the assertion still requires the success notice.
  let copied = false;
  for (let attempt = 1; attempt <= 2 && !copied; attempt++) {
    assert.ok(
      await cdp.ensureFocus(),
      `harness window could not take X focus for the clipboard copy (attempt ${attempt})`,
    );
    assert.equal(await evalJsStrict(clickTestId('canvas-copy')), true, 'clicking copy content');
    const notice = await waitForCopyNotice(10_000);
    if (notice === 'ok') { copied = true; break; }
    assert.notEqual(
      notice, 'timeout',
      'no copy notice appeared within 10s after clicking copy (neither success nor error)',
    );
    // notice === 'error': focus was lost between bringToFront and the
    // click — retry once with a fresh focus handshake.
  }
  assert.ok(copied, 'copy showed the copy-error notice twice even after refocusing — clipboard.writeText needs X focus');
  // Back to the list, delete c2 (two-step confirm).
  assert.equal(await evalJsStrict(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Đóng'); if (!b) return false; b.click(); return true; })()`), true, 'closing the canvas');
  assert.equal(await evalJsStrict(clickTestId('canvas-delete-c2')), true, 'clicking delete on c2');
  await waitFor(`!!document.querySelector('[data-testid="canvas-delete-confirm-c2"]')`, 10_000, 'delete confirm to appear');
  assert.equal(await evalJsStrict(clickTestId('canvas-delete-confirm-c2')), true, 'confirming the delete');
  await waitFor(bodyHas('Đã xoá canvas.'), 10_000, 'deleted notice to appear');
  assert.equal(await evalJsStrict(bodyHas('Trang HTML')), false, 'deleted canvas leaves the list');
  assert.equal(await evalJsStrict(bodyHas('Ghi chú tuần')), true, 'the other canvas stays listed');
});

test('renderer: empty list shows the empty message and does not crash', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJsStrict(`window.__mountCanvas('empty')`), true, 'mounting CanvasView empty');
  await waitFor(`!!document.querySelector('[data-testid="canvas-empty"]')`, 10_000, 'empty message to appear');
  assert.equal(await evalJsStrict(bodyHas('chưa có canvas nào')), true, 'empty message text');
  assert.equal(await evalJsStrict(`document.querySelectorAll('[data-testid^="canvas-item-"]').length`), 0, 'no canvas rows');
});

test('renderer: failed list shows the load error and does not crash', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJsStrict(`window.__mountCanvas('load-fails')`), true, 'mounting CanvasView load-fails');
  // The view shows the failure's message (same pattern as SkillsView:
  // e.message when present, i18n loadError otherwise).
  await waitFor(bodyHas('list failed'), 10_000, 'load error to appear');
  assert.equal(await evalJsStrict(`document.querySelectorAll('[data-testid^="canvas-item-"]').length`), 0, 'no canvas rows on load failure');
});


test('renderer: stale bot-list and canvas-detail responses cannot replace the selected bot', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJsStrict(`window.__mountCanvas('race')`), true, 'mounting CanvasView race scenario');
  await waitFor(`window.__canvasPendingLists.get('bot-a')?.length === 1`, 10_000, 'initial Bot A list request');
  assert.equal(await evalJsStrict(`window.__switchCanvasBot('bot-b'); true`), true, 'switching to Bot B');
  await waitFor(`window.__canvasPendingLists.get('bot-b')?.length === 1`, 10_000, 'Bot B list request');
  assert.equal(await evalJsStrict(`window.__resolveCanvasList('bot-b', 0, [{ id: 'b1', title: 'Bot B Canvas', version: 1, updatedAt: '2027-01-01T00:00:00.000Z', blockCount: 1 }]); true`), true, 'resolving current Bot B list');
  await waitFor(bodyHas('Bot B Canvas'), 10_000, 'Bot B canvas to appear');
  assert.equal(await evalJsStrict(clickTestId('canvas-open-b1')), true, 'opening Bot B canvas');
  await waitFor(`window.__canvasPendingDocuments.length === 1`, 10_000, 'Bot B detail request');
  assert.equal(await evalJsStrict(`window.__switchCanvasBot('bot-a'); true`), true, 'switching back to Bot A');
  await waitFor(`window.__canvasPendingLists.get('bot-a')?.length === 2`, 10_000, 'new Bot A list request');
  assert.equal(await evalJsStrict(bodyHas('Bot B Canvas')), false, 'previous bot summaries are cleared during the switch');
  assert.equal(await evalJsStrict(`window.__resolveCanvasList('bot-a', 1, [{ id: 'a2', title: 'Current Bot A Canvas', version: 1, updatedAt: '2027-01-01T00:00:00.000Z', blockCount: 1 }]); true`), true, 'resolving current Bot A list');
  await waitFor(bodyHas('Current Bot A Canvas'), 10_000, 'current Bot A canvas to appear');
  assert.equal(await evalJsStrict(`window.__resolveCanvasDocument(0, { id: 'b1', title: 'Stale Bot B Detail', blocks: [], version: 1, updatedAt: '2027-01-01T00:00:00.000Z', botId: 'bot-b' }); true`), true, 'resolving stale Bot B detail');
  await sleep(300);
  assert.equal(await evalJsStrict(`!!document.querySelector('[data-testid="canvas-content"]')`), false, 'stale detail is not rendered under Bot A');
  assert.equal(await evalJsStrict(`window.__resolveCanvasList('bot-a', 0, [{ id: 'a1', title: 'Stale Bot A Canvas', version: 1, updatedAt: '2026-01-01T00:00:00.000Z', blockCount: 1 }]); true`), true, 'resolving the older Bot A list last');
  await sleep(300);
  assert.equal(await evalJsStrict(bodyHas('Current Bot A Canvas')), true, 'newer Bot A result remains visible');
  assert.equal(await evalJsStrict(bodyHas('Stale Bot A Canvas')), false, 'older Bot A result cannot overwrite the current list');
});


test('renderer: pending canvas reads are ignored after unmount', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJsStrict(`window.__mountCanvas('race')`), true, 'mounting CanvasView race scenario');
  await waitFor(`window.__canvasPendingLists.get('bot-a')?.length === 1`, 10_000, 'pending list request');
  assert.equal(await evalJsStrict(`window.__resolveCanvasList('bot-a', 0, [{ id: 'c-pending', title: 'Pending Canvas', version: 1, updatedAt: '2027-01-01T00:00:00.000Z', blockCount: 1 }]); true`), true, 'resolving list');
  await waitFor(bodyHas('Pending Canvas'), 10_000, 'canvas list to appear');
  assert.equal(await evalJsStrict(clickTestId('canvas-open-c-pending')), true, 'opening pending canvas');
  await waitFor(`window.__canvasPendingDocuments.length === 1`, 10_000, 'pending detail request');
  assert.equal(await evalJsStrict(`window.__unmountCanvas(); true`), true, 'unmounting CanvasView');
  assert.equal(await evalJsStrict(`window.__resolveCanvasDocument(0, { id: 'c-pending', title: 'Unmounted Detail', blocks: [], version: 1, updatedAt: '2027-01-01T00:00:00.000Z', botId: 'bot-a' }); true`), true, 'resolving detail after unmount');
  await sleep(300);
  assert.equal(await evalJsStrict(`window.__mountCanvas('loaded')`), true, 'mounting a fresh CanvasView');
  await waitFor(bodyHas('Ghi chú tuần'), 10_000, 'fresh view list to load');
  assert.equal(await evalJsStrict(bodyHas('Unmounted Detail')), false, 'unmounted detail cannot leak into a later view');
});
