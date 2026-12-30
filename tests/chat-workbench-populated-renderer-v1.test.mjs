/**
 * Real Electron/Chromium acceptance for the populated ChatView workbench.
 *
 * This mounts the production ChatView component with deterministic fixture
 * messages and tool events, verifies readable tool output and state transitions,
 * and captures light/dark UI artifacts. It does not contact a model,
 * provider, filesystem, microphone or user account.
 *
 * Run: xvfb-run -a node --test tests/chat-workbench-populated-renderer-v1.test.mjs
 * Skips without DISPLAY, matching the repository's other Electron renderer
 * smoke tests. The existing CI UI-acceptance artifact step uploads the PNGs.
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
const FIXTURE = path.join(REPO, 'tests', 'fixtures', 'chat-workbench-populated-v120-harness.tsx');
const USER_DATA_DIR = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-chat-workbench-v1-')), 'electron-profile');
const TMP_DIR = path.dirname(USER_DATA_DIR);
const BUNDLE = path.join(TMP_DIR, 'bundle.js');
const ARTIFACT_DIR = path.join(REPO, 'artifacts', 'ui-acceptance', 'workbench-chat');
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let child = null;
let ws = null;
const pageExceptions = [];
const cdp = createCdpHarness((payload) => {
  if (!ws || ws.readyState !== WebSocket.OPEN) throw new Error('CDP websocket is not open');
  ws.send(payload);
});
const { evalJsStrict, waitFor, cdpCall } = cdp;

function attachWs(pageUrl) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(pageUrl);
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP websocket failed to open'));
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') {
        pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1200));
        return;
      }
      cdp.handleMessage(message);
    };
  });
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let activePort = null;
  let pageUrl = null;
  let lastError = 'DevToolsActivePort not published';
  while (Date.now() < deadline) {
    try {
      activePort = await readDevToolsPort(USER_DATA_DIR);
      if (activePort !== null) {
        const response = await fetch(`http://127.0.0.1:${activePort}/json/list`);
        if (response.ok) {
          const targets = await response.json();
          const page = targets.find((target) => target.type === 'page' && target.url.includes('harness.html'));
          if (page) { pageUrl = page.webSocketDebuggerUrl; break; }
        } else {
          lastError = `HTTP ${response.status}`;
        }
      }
    } catch (error) {
      lastError = `${error.name}: ${error.message}`;
    }
    await sleep(400);
  }
  assert.ok(
    pageUrl,
    `Electron harness did not publish a CDP page within ${CDP_DEADLINE_MS / 1000}s (port=${activePort ?? 'pending'}, last=${lastError})`,
  );
  await attachWs(pageUrl);
  cdp.send('Runtime.enable');
  await cdpCall('Page.enable', {}, 5_000);
  await waitFor(
    `typeof window.__mountPopulatedChat === 'function'`,
    30_000,
    'populated ChatView fixture to load',
  );
}

async function launchHarness() {
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  fs.writeFileSync(path.join(TMP_DIR, 'package.json'), JSON.stringify({
    name: 'open-bot-chat-workbench-populated-harness',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(TMP_DIR, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'harness.html'));
});
`, 'utf8');
  fs.writeFileSync(path.join(TMP_DIR, 'harness.html'), `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Open Bot populated chat acceptance</title>
<link rel="stylesheet" href="./styles.css">
<div id="root"></div>
<script src="./bundle.js"></script>
`, 'utf8');
  fs.copyFileSync(
    path.join(REPO, 'apps', 'desktop', 'src', 'renderer', 'styles.css'),
    path.join(TMP_DIR, 'styles.css'),
  );

  await build({
    entryPoints: [FIXTURE],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: BUNDLE,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
    // Mirror the repository's existing TTS renderer harness: Vite resolves
    // Markdown's case-sensitive parser path and emits ?url assets, while this
    // focused esbuild bundle needs those two explicit test-only resolutions.
    plugins: [{
      name: 'chat-workbench-renderer-test-resolvers',
      setup(esbuild) {
        esbuild.onResolve({ filter: /^\.\/markdown$/ }, (args) => {
          if (args.importer.endsWith('Markdown.tsx')) {
            return {
              path: path.join(REPO, 'apps', 'desktop', 'src', 'renderer', 'components', 'markdown.ts'),
            };
          }
          return undefined;
        });
        esbuild.onResolve({ filter: /\?url$/ }, () => ({
          path: 'worklet-url-stub',
          namespace: 'chat-workbench-stub',
        }));
        esbuild.onLoad({ filter: /.*/, namespace: 'chat-workbench-stub' }, () => ({
          contents: 'module.exports = "worklet-stub.js";',
          loader: 'js',
        }));
      },
    }],
  });

  fs.rmSync(path.join(USER_DATA_DIR, 'DevToolsActivePort'), { force: true });
  child = spawn(ELECTRON, [
    TMP_DIR,
    '--no-sandbox',
    '--remote-debugging-port=0',
    `--user-data-dir=${USER_DATA_DIR}`,
  ], {
    cwd: TMP_DIR,
    detached: process.platform !== 'win32',
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => {});
  await connectCdp();
}

async function captureScreenshot(name) {
  const result = await cdpCall(
    'Page.captureScreenshot',
    { format: 'png', fromSurface: true, captureBeyondViewport: true },
    15_000,
  );
  assert.ok(typeof result?.data === 'string' && result.data.length > 0, `CDP returned no PNG for ${name}`);
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const png = Buffer.from(result.data, 'base64');
  fs.writeFileSync(path.join(ARTIFACT_DIR, `${name}.png`), png);
  const renderer = await evalJsStrict(`({
    width: window.innerWidth,
    height: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
    theme: document.documentElement.getAttribute('data-theme') || 'system'
  })`);
  const manifestPath = path.join(ARTIFACT_DIR, 'chat-workbench-populated-manifest.json');
  const expectedHead = process.env.UI_POPULATED_CHAT_EXPECTED_HEAD_SHA;
  assert.match(expectedHead ?? '', /^[0-9a-f]{40}$/, 'populated Chat evidence must pin the exact PR head');
  let manifest = { headSha: expectedHead, runtime: 'real Electron / Chromium DevTools Protocol', workflowRunId: process.env.GITHUB_RUN_ID ?? null, workflowAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null, workflowCommit: process.env.GITHUB_SHA ?? null, screenshots: [] };
  if (fs.existsSync(manifestPath)) {
    try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch { /* replace invalid test artifact manifest */ }
  }
  manifest.screenshots.push({
    filename: `${name}.png`,
    bytes: png.length,
    renderer,
    capturedAt: new Date().toISOString(),
  });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
}

async function quitApp() {
  if (ws) {
    try { ws.close(); } catch { /* socket already closed */ }
    ws = null;
  }
  cdp.clearPending();
  if (!child) return;
  const processHandle = child;
  child = null;
  const pid = processHandle.pid;
  signalAppProcessTree(processHandle, 'SIGTERM');
  const [leaderExited, groupExited] = await Promise.all([
    waitForExit(processHandle, 5000),
    waitForProcessGroupExit(pid, 5000),
  ]);
  if (!leaderExited || !groupExited) {
    signalAppProcessTree(processHandle, 'SIGKILL');
    const [leaderKilled, groupKilled] = await Promise.all([
      waitForExit(processHandle, 5000),
      waitForProcessGroupExit(pid, 5000),
    ]);
    if (!leaderKilled || !groupKilled) throw new Error(`Electron process tree did not exit; pid=${pid}`);
  }
}

test.before(async () => {
  if (hasDisplay) await launchHarness();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\n')}`);
});

test('renderer: populated chat and tool cards remain readable and responsive', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJsStrict('window.__mountPopulatedChat()'), true, 'mounting real ChatView fixture');
  await waitFor(
    `document.querySelector('.chat-message-log[role="log"]') &&
      document.querySelectorAll('.msg.user').length === 1 &&
      document.querySelectorAll('.msg.assistant').length === 1 &&
      document.querySelectorAll('.tool-card').length === 2`,
    10_000,
    'populated chat, assistant response and both tool cards',
  );

  assert.equal(await evalJsStrict('document.documentElement.lang'), 'vi', 'populated ChatView starts in the Vietnamese UI locale');

  assert.equal(await evalJsStrict(`document.querySelectorAll('.tool-card:not([open])').length`), 1);
  assert.equal(await evalJsStrict(`document.querySelectorAll('.tool-card[open]').length`), 1);

  const initialText = await evalJsStrict('document.querySelector(".chat-body").textContent');
  assert.ok(initialText.includes('Review summary'), 'assistant response renders as a real message');
  assert.ok(initialText.includes('Review the authentication middleware'), 'user prompt is present');
  assert.equal(
    await evalJsStrict(`document.querySelectorAll('.msg.assistant .md-h2').length`),
    1,
    'assistant Markdown heading is rendered by the production Markdown component',
  );
  assert.equal(
    await evalJsStrict(`document.querySelectorAll('.msg.assistant pre code').length`),
    1,
    'assistant Markdown code block is rendered',
  );
  const usage = await evalJsStrict(`document.querySelector('[data-testid="turn-usage"]')?.textContent.trim() ?? ''`);
  assert.ok(usage.length > 0, 'the per-turn token/cost footer is rendered');
  const toolTranscriptText = await evalJsStrict(`Array.from(document.querySelectorAll('.tool-card')).map((card) => card.textContent ?? '').join('\\n')`);
  assert.ok(toolTranscriptText.includes('src/auth/middleware.ts'), 'tool arguments remain readable');
  assert.ok(toolTranscriptText.includes('application/json'), 'ordinary tool metadata remains readable');
  assert.ok(toolTranscriptText.includes('Read 84 lines from the authentication middleware.'), 'tool result summary remains readable');

  await evalJsStrict(`document.documentElement.setAttribute('data-theme', 'light')`);
  await captureScreenshot('populated-chat-light');

  assert.equal(await evalJsStrict(`(() => {
    const card = Array.from(document.querySelectorAll('.tool-card')).find((item) => !item.open);
    if (!card) return false;
    card.querySelector('summary').click();
    return true;
  })()`), true, 'expand completed tool card');
  await waitFor(
    `document.querySelectorAll('.tool-card')[0]?.open === true`,
    5_000,
    'completed tool arguments and result to expand',
  );
  const expandedText = await evalJsStrict('document.querySelector(".chat-body").textContent');
  assert.ok(expandedText.includes('Read 84 lines from the authentication middleware.'), 'tool result details are readable after expansion');
  assert.equal(expandedText.includes('CHAT_COPY_ARGUMENT_SECRET_DO_NOT_LEAK'), false, 'raw argument credential is absent from the rendered tool card');
  assert.equal(expandedText.includes('CHAT_COPY_RESULT_SECRET_DO_NOT_LEAK'), false, 'raw result credential is absent from the rendered tool card');

  const clipboardInstalled = await evalJsStrict(`(() => {
    window.__clipboardWrites = [];
    window.__clipboardShouldReject = false;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value) => {
          if (window.__clipboardShouldReject) throw new Error('Clipboard denied');
          window.__clipboardWrites.push(value);
        },
      },
    });
    return typeof navigator.clipboard?.writeText === 'function';
  })()`);
  assert.equal(clipboardInstalled, true, 'intercepting the real ChatView clipboard boundary in Electron');

  const copyArgumentsButton = '[data-testid="copy-tool-arguments-acceptance-tool-complete"]';
  assert.equal(await evalJsStrict(`Boolean(document.querySelector('${copyArgumentsButton}'))`), true, 'completed tool arguments expose a copy action');
  await evalJsStrict(`document.querySelector('${copyArgumentsButton}').click()`);
  await waitFor('window.__clipboardWrites.length === 1', 5_000, 'redacted tool arguments copied to clipboard');
  const copiedArguments = await evalJsStrict('window.__clipboardWrites[0]');
  const visibleArguments = await evalJsStrict(`document.querySelector('.tool-card-output:not(.tool-card-result) pre')?.textContent ?? ''`);
  assert.equal(copiedArguments, visibleArguments, 'clipboard receives the exact safe text shown in the arguments panel');
  assert.ok(copiedArguments.includes('<redacted>'), 'copied arguments retain the visible redaction marker');
  assert.ok(copiedArguments.includes('src/auth/middleware.ts'), 'ordinary argument values remain copyable');
  assert.equal(copiedArguments.includes('CHAT_COPY_ARGUMENT_SECRET_DO_NOT_LEAK'), false, 'raw credential-shaped argument never reaches clipboard');
  await waitFor(`document.querySelector('${copyArgumentsButton}')?.getAttribute('aria-label') === 'Đã sao chép'`, 5_000, 'localized accessible argument-copy success feedback');

  const copyResultButton = '[data-testid="copy-tool-result-acceptance-tool-complete"]';
  assert.equal(await evalJsStrict(`Boolean(document.querySelector('${copyResultButton}'))`), true, 'completed tool result exposes a copy action');
  await evalJsStrict(`document.querySelector('${copyResultButton}').click()`);
  await waitFor('window.__clipboardWrites.length === 2', 5_000, 'redacted tool result copied to clipboard');
  const copiedResult = await evalJsStrict('window.__clipboardWrites[1]');
  const visibleResult = await evalJsStrict(`document.querySelector('.tool-card-result pre')?.textContent ?? ''`);
  assert.equal(copiedResult, visibleResult, 'clipboard receives the exact safe text shown in the result panel');
  assert.ok(copiedResult.includes('<redacted>'), 'copied result retains the visible redaction marker');
  assert.ok(copiedResult.includes('Read 84 lines from the authentication middleware.'), 'ordinary result text remains copyable');
  assert.equal(copiedResult.includes('CHAT_COPY_RESULT_SECRET_DO_NOT_LEAK'), false, 'raw credential-shaped result never reaches clipboard');
  await waitFor(`document.querySelector('${copyResultButton}')?.getAttribute('aria-label') === 'Đã sao chép'`, 5_000, 'localized accessible result-copy success feedback');

  await evalJsStrict('window.__clipboardShouldReject = true');
  await evalJsStrict(`document.querySelector('${copyResultButton}').click()`);
  await waitFor(`document.querySelector('${copyResultButton}')?.getAttribute('aria-label') === 'Không thể sao chép đầu ra.'`, 5_000, 'clipboard failure feedback announced to assistive technology');
  const liveStatus = await evalJsStrict(`document.querySelector('.tool-card-result .tool-card-live-status')?.textContent`);
  assert.equal(liveStatus, 'Không thể sao chép đầu ra.', 'copy failure uses the localized polite live status');

  await captureScreenshot('tool-card-expanded-light');

  await evalJsStrict(`document.documentElement.setAttribute('data-theme', 'dark')`);
  assert.equal(await evalJsStrict(`document.documentElement.getAttribute('data-theme')`), 'dark');
  await captureScreenshot('populated-chat-dark');

  await cdpCall('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  }, 5_000);
  const mobileGeometry = await evalJsStrict(`(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    composerWidth: Math.round(document.querySelector('.chat-input').getBoundingClientRect().width),
    toolCardWidth: Math.round(document.querySelector('.tool-card').getBoundingClientRect().width)
  }))()`);
  assert.equal(mobileGeometry.viewportWidth, 390, 'the harness should exercise the 390px mobile CSS viewport');
  assert.equal(mobileGeometry.documentWidth > mobileGeometry.clientWidth, false, 'the populated chat must not overflow horizontally on mobile');
  assert.ok(mobileGeometry.composerWidth > 0 && mobileGeometry.toolCardWidth > 0);
  const codeRegion = await evalJsStrict(`(() => {
    const region = document.querySelector('[data-testid="code-block-scroll-region"]');
    if (!region) return null;
    region.focus();
    return {
      focused: document.activeElement === region,
      tabIndex: region.tabIndex,
      role: region.getAttribute('role'),
      label: region.getAttribute('aria-label'),
      overflowX: getComputedStyle(region).overflowX,
      hasHorizontalOverflow: region.scrollWidth > region.clientWidth
    };
  })()`);
  assert.ok(codeRegion, 'fenced code exposes a named scroll region');
  assert.equal(codeRegion.focused, true, 'code region receives keyboard focus');
  assert.equal(codeRegion.tabIndex, 0, 'code region is in the sequential tab order');
  assert.equal(codeRegion.role, 'region', 'code region is exposed to assistive technology');
  assert.ok(codeRegion.label?.trim(), 'code region has a localized accessible name');
  assert.equal(codeRegion.overflowX, 'auto', 'code region keeps its horizontal scroll behavior');
  assert.equal(codeRegion.hasHorizontalOverflow, true, 'long code remains horizontally scrollable on mobile');
  await captureScreenshot('populated-chat-mobile-dark');
  await cdpCall('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'ArrowRight',
    code: 'ArrowRight',
    windowsVirtualKeyCode: 39,
    nativeVirtualKeyCode: 39,
  }, 5_000);
  await cdpCall('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'ArrowRight',
    code: 'ArrowRight',
    windowsVirtualKeyCode: 39,
    nativeVirtualKeyCode: 39,
  }, 5_000);
  await waitFor(
    `document.querySelector('[data-testid="code-block-scroll-region"]')?.scrollLeft > 0`,
    2_000,
    'ArrowRight scrolls the focused fenced-code region',
  );
  await cdpCall('Emulation.clearDeviceMetricsOverride', {}, 5_000);

  const geometry = await evalJsStrict(`(() => {
    const region = document.querySelector('.chat-message-log[role="log"]');
    const composer = document.querySelector('.chat-input');
    const card = document.querySelector('.tool-card');
    return {
      viewportWidth: window.innerWidth,
      historyWidth: Math.round(region.getBoundingClientRect().width),
      composerWidth: Math.round(composer.getBoundingClientRect().width),
      toolCardWidth: Math.round(card.getBoundingClientRect().width),
      horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth
    };
  })()`);
  assert.ok(geometry.historyWidth > 0 && geometry.composerWidth > 0 && geometry.toolCardWidth > 0);
  assert.equal(geometry.horizontalOverflow, false, 'the populated chat should not introduce viewport-level horizontal overflow');
});
