/**
 * Real Electron renderer regression for MCP Tasks asynchronous races.
 * A bare Electron window mounts the real component with deferred IPC mocks,
 * allowing the test to resolve list/cancel operations in adversarial order.
 *
 * Run: xvfb-run -a node --test tests/mcp-tasks-view-concurrency-renderer.test.mjs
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
import { createCdpHarness } from './cdp-wait.mjs';
import { signalAppProcessTree, waitForExit, waitForProcessGroupExit } from './process-tree.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-mcp-tasks-races-'));
const bundlePath = path.join(tmpDir, 'bundle.js');
const cdpUserDataDir = path.join(tmpDir, 'electron-cdp-profile');

let child = null;
let childSpawnError = null;
let childExit = null;
let childStderr = '';
let cdpPort = null;
let ws = null;
const pageExceptions = [];
const cdp = createCdpHarness((message) => ws?.send(message), { evaluateTimeoutMs: 10_000 });

async function evalJs(expression) {
  return cdp.evalJsStrict(expression);
}

async function waitFor(expression, timeoutMs, label) {
  return cdp.waitFor(expression, timeoutMs, label);
}

async function attachWs(pageUrl) {
  await new Promise((resolve, reject) => {
    ws = new WebSocket(pageUrl);
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('MCP Tasks CDP websocket failed to open'));
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') {
        pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1000));
        return;
      }
      cdp.handleMessage(message);
    };
  });
  await cdp.cdpCall('Runtime.enable');
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  let lastTargets = [];
  let lastFetchError = null;

  while (Date.now() < deadline) {
    if (childSpawnError || childExit) break;
    const port = cdpPort ?? readDevToolsPort(cdpUserDataDir, undefined, childStderr);
    if (port === null) {
      lastFetchError = 'DevToolsActivePort not published yet';
    } else {
      cdpPort = port;
      try {
        const response = await fetch('http://127.0.0.1:' + port + '/json/list');
        if (!response.ok) {
          lastFetchError = 'HTTP ' + response.status;
        } else {
          const targets = await response.json();
          lastTargets = Array.isArray(targets)
            ? targets.slice(0, 8).map((target) => ({ type: target.type, url: target.url }))
            : [];
          const page = Array.isArray(targets)
            ? targets.find((target) => target.type === 'page' && target.url.includes('harness.html'))
            : null;
          if (page) {
            pageUrl = page.webSocketDebuggerUrl;
            break;
          }
        }
      } catch (error) {
        lastFetchError = error.name + ': ' + error.message;
      }
    }
    await sleep(500);
  }

  if (!pageUrl) {
    throw new Error(
      'MCP Tasks harness target did not appear in ' + (CDP_DEADLINE_MS / 1000) + 's; ' +
      'port=' + (cdpPort ?? 'not-published') + '; pid=' + (child?.pid ?? 'unknown') + '; ' +
      'spawnError=' + (childSpawnError ?? 'none') + '; exit=' + JSON.stringify(childExit) + '; ' +
      'lastFetchError=' + (lastFetchError ?? 'none') + '; targets=' + JSON.stringify(lastTargets) + '; ' +
      'stderrTail=' + (childStderr.trim().slice(-3000) || '<empty>'),
    );
  }

  await attachWs(pageUrl);
  await waitFor(
    'typeof window.__mountMcpTasksView === "function"',
    30_000,
    'MCP Tasks harness mount functions',
  );
}

async function launchHarness() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'open-bot-mcp-tasks-races-harness',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1000,
    height: 750,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'harness.html'));
});
`, 'utf8');

  const styles = fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MCP Tasks concurrency harness</title>
<style>${styles}</style>
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');

  await build({
    entryPoints: [path.join(REPO, 'tests/fixtures/mcp-tasks-view-concurrency-harness.tsx')],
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
  if (ws) {
    try { await evalJs('window.__unmountMcpTasksView?.()'); } catch { /* target may already be gone */ }
    try { ws.close(); } catch { /* already closed */ }
    ws = null;
  }
  cdp.clearPending();
  if (!child) return;
  const proc = child;
  child = null;
  signalAppProcessTree(proc, 'SIGTERM');
  if (!(await waitForExit(proc, 5_000))) {
    signalAppProcessTree(proc, 'SIGKILL');
    await waitForProcessGroupExit(proc.pid, 5_000);
  }
}

function makeTask(key, label, status) {
  const now = Date.now();
  return {
    key,
    taskId: key,
    serverName: 'deferred-test-server',
    method: 'tools/test',
    label,
    status,
    specVersion: '2026-07-28',
    createdAt: now - 1_000,
    updatedAt: now,
    timedOut: false,
    pollIntervalMs: 1_000,
    workspaceDir: '/workspace/' + key,
  };
}

const hasTask = (label) =>
  `Array.from(document.querySelectorAll('.task-list li strong')).some((node) => node.textContent === ${JSON.stringify(label)})`;

const clickRefresh = `(() => {
  const button = document.querySelector('[data-testid="mcp-tasks-refresh"]');
  if (!button || button.disabled) return false;
  button.click();
  return true;
})()`;

test.before(async () => {
  if (!hasDisplay) return;
  assert.ok(fs.existsSync(ELECTRON), 'Electron binary missing at ' + ELECTRON);
  await launchHarness();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, 'renderer threw: ' + pageExceptions.slice(0, 3).join('\n'));
});

test('MCP Tasks real renderer ignores stale reads, honors push snapshots and serializes cancellation', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJs('window.__mountMcpTasksView()'), true, 'mounting real MCP Tasks view');
  await waitFor('window.__pendingMcpTaskListCount() === 1', 15_000, 'initial deferred task list');

  // Start from a completed task so the five-second poll cannot interfere
  // with the deliberate manual-refresh ordering below.
  assert.equal(await evalJs(`window.__resolveMcpTaskList(0, ${JSON.stringify([makeTask('initial', 'Initial snapshot', 'completed')])})`), true);
  await waitFor(hasTask('Initial snapshot'), 10_000, 'initial task snapshot');

  // Two refreshes overlap. Resolve the newest request first, then the older.
  assert.equal(await evalJs(clickRefresh), true, 'starting first manual refresh');
  await waitFor('window.__pendingMcpTaskListCount() === 2', 5_000, 'first manual refresh request');
  assert.equal(await evalJs(clickRefresh), true, 'starting second manual refresh');
  await waitFor('window.__pendingMcpTaskListCount() === 3', 5_000, 'second manual refresh request');
  assert.equal(await evalJs(`window.__resolveMcpTaskList(2, ${JSON.stringify([makeTask('latest', 'Latest snapshot', 'completed')])})`), true);
  await waitFor(hasTask('Latest snapshot'), 10_000, 'newest snapshot applied');
  assert.equal(await evalJs(`window.__resolveMcpTaskList(1, ${JSON.stringify([makeTask('stale', 'Stale snapshot', 'working')])})`), true);
  await sleep(250);
  assert.equal(await evalJs(hasTask('Latest snapshot')), true, 'late older response cannot replace the latest snapshot');
  assert.equal(await evalJs(hasTask('Stale snapshot')), false, 'stale snapshot is ignored');

  // A pushed state invalidates an in-flight list read.
  assert.equal(await evalJs(clickRefresh), true, 'starting a list read before a push');
  await waitFor('window.__pendingMcpTaskListCount() === 4', 5_000, 'pending list read before push');
  const pushed = [makeTask('pushed', 'Push event snapshot', 'completed')];
  assert.equal(await evalJs(`window.__pushMcpTasks(${JSON.stringify(pushed)})`), true, 'dispatching mcp-tasks:changed');
  await waitFor(hasTask('Push event snapshot'), 10_000, 'push snapshot applied');
  assert.equal(await evalJs(`window.__resolveMcpTaskList(3, ${JSON.stringify([makeTask('old-poll', 'Pre-push stale snapshot', 'completed')])})`), true);
  await sleep(250);
  assert.equal(await evalJs(hasTask('Push event snapshot')), true, 'older in-flight list cannot overwrite push state');
  assert.equal(await evalJs(hasTask('Pre-push stale snapshot')), false);

  // Two active rows still allow only one outstanding cancellation.
  const activeTasks = [
    makeTask('cancel-one', 'Cancelable task one', 'working'),
    makeTask('cancel-two', 'Cancelable task two', 'input_required'),
  ];
  assert.equal(await evalJs(`window.__pushMcpTasks(${JSON.stringify(activeTasks)})`), true);
  await waitFor('document.querySelectorAll(".task-list li").length === 2', 10_000, 'two active task rows');
  const doubleClick = `(() => {
    const first = document.querySelector('[data-testid="mcp-task-cancel-cancel-one"]');
    const second = document.querySelector('[data-testid="mcp-task-cancel-cancel-two"]');
    if (!first || !second) return false;
    first.click();
    second.click();
    return true;
  })()`;
  assert.equal(await evalJs(doubleClick), true, 'attempting two cancellation clicks');
  await waitFor('window.__mcpTaskCancelCalls().length === 1', 5_000, 'exactly one cancellation IPC call');
  assert.equal(
    await evalJs(`(() => {
      const first = document.querySelector('[data-testid="mcp-task-cancel-cancel-one"]');
      const second = document.querySelector('[data-testid="mcp-task-cancel-cancel-two"]');
      return first?.disabled === true && second?.disabled === true;
    })()`),
    true,
    'all Cancel actions remain disabled while the single cancellation is pending',
  );

  const listCountBeforeCancelResolve = await evalJs('window.__pendingMcpTaskListCount()');
  assert.equal(await evalJs('window.__resolveMcpTaskCancel()'), true, 'resolving the single cancellation');
  await waitFor(
    `window.__pendingMcpTaskListCount() > ${listCountBeforeCancelResolve}`,
    10_000,
    'post-cancel refresh request',
  );
  const listCountAfterCancelResolve = await evalJs('window.__pendingMcpTaskListCount()');
  const finalTasks = [
    makeTask('cancel-one', 'Cancelable task one', 'cancelled'),
    makeTask('cancel-two', 'Cancelable task two', 'completed'),
  ];
  // Resolve the latest outstanding request first. If a scheduled poll
  // overlapped, its older response must remain unable to replace this list.
  for (let index = listCountAfterCancelResolve - 1; index >= listCountBeforeCancelResolve; index -= 1) {
    assert.equal(await evalJs(`window.__resolveMcpTaskList(${index}, ${JSON.stringify(finalTasks)})`), true);
  }
  await waitFor(
    `Array.from(document.querySelectorAll('.task-list button[data-testid]')).filter((button) => button.dataset.testid?.startsWith('mcp-task-cancel-')).length === 0`,
    10_000,
    'cancel actions removed for terminal tasks',
  );

  // A pending refresh resolved after unmount must not update the dead view.
  const beforeUnmountRefresh = await evalJs('window.__pendingMcpTaskListCount()');
  assert.equal(await evalJs(clickRefresh), true);
  await waitFor(
    `window.__pendingMcpTaskListCount() > ${beforeUnmountRefresh}`,
    5_000,
    'refresh to remain pending before unmount',
  );
  const unmountRefreshIndex = (await evalJs('window.__pendingMcpTaskListCount()')) - 1;
  assert.equal(await evalJs('window.__unmountMcpTasksView()'), true);
  assert.equal(await evalJs(`window.__resolveMcpTaskList(${unmountRefreshIndex}, ${JSON.stringify(finalTasks)})`), true);
  await sleep(150);

  // Also cover a cancellation completing after unmount; its finally block
  // must release the ref without scheduling renderer state updates.
  assert.equal(await evalJs('window.__mountMcpTasksView()'), true, 'remounting for unmount-during-cancel coverage');
  await waitFor('window.__pendingMcpTaskListCount() === 1', 10_000, 'remount initial list request');
  assert.equal(await evalJs(`window.__resolveMcpTaskList(0, ${JSON.stringify([makeTask('unmount-cancel', 'Unmount cancellation', 'working')])})`), true);
  await waitFor(hasTask('Unmount cancellation'), 10_000, 'active task before unmount');
  assert.equal(
    await evalJs(`(() => {
      const button = document.querySelector('[data-testid="mcp-task-cancel-unmount-cancel"]');
      if (!button || button.disabled) return false;
      button.click();
      return true;
    })()`),
    true,
    'starting cancellation before unmount',
  );
  await waitFor('window.__mcpTaskCancelCalls().length === 1', 5_000, 'unmount cancellation IPC started');
  assert.equal(await evalJs('window.__unmountMcpTasksView()'), true);
  assert.equal(await evalJs('window.__resolveMcpTaskCancel()'), true, 'resolving cancellation after unmount');
  await sleep(200);
});
