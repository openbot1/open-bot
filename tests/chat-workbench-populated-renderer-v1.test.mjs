/**
 * Real Electron/Chromium acceptance for the populated ChatView workbench.
 *
 * This mounts the production ChatView component with deterministic fixture
 * messages and tool events, verifies display-only secret redaction and tool
 * states, and captures light/dark UI artifacts. It makes no live model,
 * provider, network, microphone or user-account calls. It reads only checked-out
 * renderer source/style assets and uses isolated temp/UI-artifact paths; it does
 * not inspect arbitrary user/workspace files.
 *
 * Run on Linux: xvfb-run -a node --test tests/chat-workbench-populated-renderer-v1.test.mjs
 * Run on Windows/macOS: node --test tests/chat-workbench-populated-renderer-v1.test.mjs
 * Linux skips without DISPLAY; Windows/macOS use their native runner desktop.
 * The CI platform matrix uploads a separate screenshot artifact per OS.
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

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = process.platform === 'win32'
  ? path.join(REPO, 'node_modules', 'electron', 'dist', 'electron.exe')
  : process.platform === 'darwin'
    ? path.join(REPO, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
    : path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const FIXTURE = path.join(REPO, 'tests', 'fixtures', 'chat-workbench-populated-v120-harness.tsx');
const USER_DATA_DIR = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-chat-workbench-v1-')), 'electron-profile');
const TMP_DIR = path.dirname(USER_DATA_DIR);
const BUNDLE = path.join(TMP_DIR, 'bundle.js');
const ARTIFACT_DIR = path.join(REPO, 'artifacts', 'ui-acceptance', 'chat-workbench-populated');
const hasDisplay = process.platform !== 'linux' || Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let child = null;
let childSpawnError = null;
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
    if (childSpawnError) {
      throw new Error(`Electron failed to spawn: ${childSpawnError.name}: ${childSpawnError.message}`);
    }
    if (child && child.exitCode !== null) {
      throw new Error(`Electron exited before CDP was ready (code=${child.exitCode}, signal=${child.signalCode ?? 'none'})`);
    }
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

  assert.ok(fs.existsSync(ELECTRON), `Electron runtime binary is missing for ${process.platform}: ${ELECTRON}`);
  fs.rmSync(path.join(USER_DATA_DIR, 'DevToolsActivePort'), { force: true });
  const electronArgs = [
    TMP_DIR,
    '--remote-debugging-port=0',
    `--user-data-dir=${USER_DATA_DIR}`,
  ];
  if (process.platform === 'linux') electronArgs.splice(1, 0, '--no-sandbox');
  childSpawnError = null;
  child = spawn(ELECTRON, electronArgs, {
    cwd: TMP_DIR,
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.once('error', (error) => { childSpawnError = error; });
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
    platform: ${JSON.stringify(process.platform)},
    architecture: ${JSON.stringify(process.arch)},
    theme: document.documentElement.getAttribute('data-theme') || 'system'
  })`);
  const manifestPath = path.join(ARTIFACT_DIR, 'manifest.json');
  let manifest = { workflowRunId: process.env.GITHUB_RUN_ID ?? null, workflowAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null, workflowCommit: process.env.GITHUB_SHA ?? null, screenshots: [] };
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
  // Close the renderer target first so Chromium releases profile handles before
  // Electron exits. Windows runners can otherwise retain the temp profile.
  if (ws) {
    try { await cdpCall('Page.close', {}, 3_000); } catch { /* target close may end the CDP socket before replying */ }
    try { ws.close(); } catch { /* socket already closed */ }
    ws = null;
  }
  cdp.clearPending();
  if (!child) return;

  const processHandle = child;
  child = null;
  const hasExited = () => processHandle.exitCode !== null || processHandle.signalCode !== null;
  const exited = hasExited()
    ? Promise.resolve()
    : new Promise((resolve) => processHandle.once('exit', resolve));

  if (!hasExited()) {
    processHandle.kill('SIGTERM');
    const graceful = await Promise.race([
      exited.then(() => true),
      sleep(5_000).then(() => false),
    ]);
    if (!graceful && !hasExited()) {
      processHandle.kill('SIGKILL');
      await Promise.race([exited, sleep(3_000)]);
    }
  }
  // Allow Electron/Chromium to release profile locks after process exit.
  await sleep(process.platform === 'win32' ? 500 : 100);
}

async function removeTempDirectory(dir) {
  const retries = process.platform === 'win32' ? 10 : 3;
  let lastError;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 200 });
      return;
    } catch (error) {
      lastError = error;
      if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(error?.code) || attempt === retries - 1) {
        throw error;
      }
      // Retry only transient file-lock errors; never silently skip cleanup.
      const waitMs = process.platform === 'win32' ? 250 * (attempt + 1) : 100 * (attempt + 1);
      await sleep(waitMs);
    }
  }
  if (lastError) throw lastError;
}

test.before(async () => {
  if (hasDisplay) await launchHarness();
});

test.after(async () => {
  try {
    if (ws && ws.readyState === WebSocket.OPEN) {
      await evalJsStrict("(() => { if (!window.__clipboardOverridesInstalled) return false; const clipboard = window.__originalClipboardDescriptor; if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard); else delete navigator.clipboard; const execCommand = window.__originalExecCommandDescriptor; if (execCommand) Object.defineProperty(document, 'execCommand', execCommand); else delete document.execCommand; delete window.__clipboardOverridesInstalled; return true; })()");
    }
  } finally {
    await quitApp();
    await removeTempDirectory(TMP_DIR);
  }
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\n')}`);
});

test('renderer: populated chat and tool cards remain readable, responsive and redacted', { skip: !hasDisplay }, async () => {
  assert.equal(await evalJsStrict('window.__mountPopulatedChat()'), true, 'mounting real ChatView fixture');
  await waitFor(
    `document.querySelector('[data-testid="chat-history-region"]') &&
      document.querySelectorAll('.msg.user').length === 1 &&
      document.querySelectorAll('.msg.assistant').length === 1 &&
      document.querySelectorAll('.tool-card').length === 2`,
    10_000,
    'populated chat, assistant response and both tool cards',
  );

  const vietnameseMessageTimes = await evalJsStrict(`(() => ({
    lang: document.documentElement.lang,
    actual: Array.from(document.querySelectorAll('.msg-time')).map((node) => node.textContent.trim()),
    expected: [
      new Date('2026-12-18T02:20:00.000Z').toLocaleString('vi'),
      new Date('2026-12-18T02:20:12.000Z').toLocaleString('vi'),
    ],
  }))()`);
  assert.equal(vietnameseMessageTimes.lang, 'vi', 'populated ChatView must start in the Vietnamese UI locale');
  assert.deepEqual(vietnameseMessageTimes.actual, vietnameseMessageTimes.expected, 'user and assistant timestamps must use the active locale');

  assert.equal(await evalJsStrict(`window.__setPopulatedChatLocale('en')`), 'en');
  await waitFor(
    `Array.from(document.querySelectorAll('.msg-time')).map((node) => node.textContent.trim()).join('|') === [
      new Date('2026-12-18T02:20:00.000Z').toLocaleString('en'),
      new Date('2026-12-18T02:20:12.000Z').toLocaleString('en'),
    ].join('|')`,
    5_000,
    'populated ChatView timestamps to update after switching to English',
  );
  const englishMessageTimes = await evalJsStrict(`Array.from(document.querySelectorAll('.msg-time')).map((node) => node.textContent.trim())`);
  assert.notDeepEqual(englishMessageTimes, vietnameseMessageTimes.actual, 'populated ChatView timestamp labels must change with locale');

  assert.equal(await evalJsStrict(`window.__setPopulatedChatLocale('vi')`), 'vi');
  await waitFor(
    `Array.from(document.querySelectorAll('.msg-time')).map((node) => node.textContent.trim()).join('|') === [
      new Date('2026-12-18T02:20:00.000Z').toLocaleString('vi'),
      new Date('2026-12-18T02:20:12.000Z').toLocaleString('vi'),
    ].join('|')`,
    5_000,
    'populated ChatView timestamps to return to Vietnamese',
  );

  assert.equal(await evalJsStrict(`document.querySelectorAll('.tool-card[data-tool-status="done"]').length`), 1);
  assert.equal(await evalJsStrict(`document.querySelectorAll('.tool-card[data-tool-status="running"]').length`), 1);

  const initialText = await evalJsStrict('document.querySelector("[data-testid=chat-history-region]").textContent');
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
  assert.equal(
    await evalJsStrict(`document.querySelectorAll('.msg.assistant .md-table').length`),
    1,
    'assistant Markdown tables render inside the populated transcript',
  );
  const usage = await evalJsStrict(`document.querySelector('[data-testid="turn-usage"]')?.textContent.trim() ?? ''`);
  assert.ok(usage.length > 0, 'the per-turn token/cost footer is rendered');
  assert.ok(initialText.includes('<redacted>'), 'tool credentials are replaced in the transcript');
  assert.ok(!initialText.includes('INLINE_TOOL_REDACTION_SECRET'), 'inline bearer secret never reaches the visible transcript');
  assert.ok(!initialText.includes('sk-inline-tool-result-secret'), 'tool result API key never reaches the visible transcript');

  await evalJsStrict(`document.documentElement.setAttribute('data-theme', 'light')`);
  await captureScreenshot('populated-chat-light');

  assert.equal(await evalJsStrict(`(() => {
    const card = document.querySelector('.tool-card[data-tool-status="done"]');
    if (!card) return false;
    card.querySelector('summary').click();
    return true;
  })()`), true, 'expand completed tool card');
  await waitFor(
    `document.querySelector('.tool-card[data-tool-status="done"]')?.open === true`,
    5_000,
    'completed tool arguments and result to expand',
  );
  const expandedText = await evalJsStrict('document.querySelector("[data-testid=chat-history-region]").textContent');
  assert.ok(expandedText.includes('Read 84 lines from the authentication middleware.'), 'tool result details are readable after expansion');
  assert.ok(!expandedText.includes('INLINE_TOOL_REDACTION_SECRET'));
  assert.ok(!expandedText.includes('sk-inline-tool-result-secret'));
  await captureScreenshot('tool-card-expanded-light');

  const lightCodeSurface = await evalJsStrict(`getComputedStyle(document.querySelector('.md-code')).backgroundColor`);
  await evalJsStrict(`document.documentElement.setAttribute('data-theme', 'dark')`);
  assert.equal(await evalJsStrict(`document.documentElement.getAttribute('data-theme')`), 'dark');
  await waitFor(
    `(() => {
      const code = document.querySelector('.md-code');
      return Boolean(code && getComputedStyle(code).backgroundColor !== ${JSON.stringify(lightCodeSurface)});
    })()`,
    5_000,
    'dark code palette to apply before desktop screenshot',
  );
  await evalJsStrict(`new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
  const darkCodeSurface = await evalJsStrict(`getComputedStyle(document.querySelector('.md-code')).backgroundColor`);
  assert.notEqual(darkCodeSurface, lightCodeSurface, 'dark screenshot must use the dark code palette before capture');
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
    const region = document.querySelector('[data-testid="chat-history-region"]');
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

  // Exercise the real Markdown code-copy control, not merely its presence.
  // The first path models Chromium's async clipboard API; the second forces
  // the selection-based fallback used when an Electron window lacks focus.
  assert.equal(await evalJsStrict(`(() => {
    const button = document.querySelector('[data-testid="copy-code-button"]');
    if (!button) return false;
    window.__clipboardWrites = [];
    window.__initialCopyLabel = button.getAttribute('aria-label') ?? button.textContent.trim();
    window.__originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard') ?? null;
    window.__originalExecCommandDescriptor = Object.getOwnPropertyDescriptor(document, 'execCommand') ?? null;
    window.__clipboardOverridesInstalled = true;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (value) => { window.__clipboardWrites.push(value); } },
    });
    button.focus();
    button.click();
    return true;
  })()`), true, 'the code-copy control is available');
  await waitFor(
    `(() => {
      const status = document.querySelector('.md-code-head [role="status"]')?.textContent.trim() ?? '';
      const button = document.querySelector('[data-testid="copy-code-button"]');
      return status.length > 0 &&
        status !== window.__initialCopyLabel &&
        status === button?.textContent.trim() &&
        status === button?.getAttribute('aria-label');
    })()`,
    5_000,
    'localized successful code-copy state to be announced politely',
  );
  const clipboardCopy = await evalJsStrict(`(() => {
    const status = document.querySelector('.md-code-head [role="status"]')?.textContent.trim() ?? '';
    window.__copySuccessLabel = status;
    return {
      copied: window.__clipboardWrites?.[0] ?? null,
      expected: document.querySelector('.md-code pre code')?.textContent ?? null,
      status,
      buttonText: document.querySelector('[data-testid="copy-code-button"]')?.textContent.trim() ?? '',
      buttonLabel: document.querySelector('[data-testid="copy-code-button"]')?.getAttribute('aria-label') ?? '',
      initialLabel: window.__initialCopyLabel
    };
  })()`);
  assert.equal(clipboardCopy.copied, clipboardCopy.expected, 'copy writes the exact unformatted code source');
  assert.ok(clipboardCopy.status.length > 0 && clipboardCopy.status !== clipboardCopy.initialLabel, 'copy success replaces the localized idle label');
  assert.equal(clipboardCopy.buttonText, clipboardCopy.status, 'the visible button exposes the localized completed action');
  assert.equal(clipboardCopy.buttonLabel, clipboardCopy.status, 'the accessible button name exposes the same completed action');

  assert.equal(await evalJsStrict(`(() => {
    const button = document.querySelector('[data-testid="copy-code-button"]');
    if (!button) return false;
    window.__fallbackCapture = null;
    window.__rejectClipboard = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => new Promise((_resolve, reject) => { window.__rejectClipboard = reject; }) },
    });
    document.execCommand = (command) => {
      const active = document.activeElement;
      window.__fallbackCapture = {
        command,
        value: active instanceof HTMLTextAreaElement ? active.value : null,
        start: active instanceof HTMLTextAreaElement ? active.selectionStart : null,
        end: active instanceof HTMLTextAreaElement ? active.selectionEnd : null,
      };
      return command === 'copy';
    };
    button.focus();
    button.click();
    return true;
  })()`), true, 'the fallback path can be exercised');
  await waitFor(
    `document.querySelector('.md-code-head [role="status"]')?.textContent.trim() === ''`,
    5_000,
    'copy status to clear while the second clipboard request is held pending',
  );
  assert.equal(await evalJsStrict(`(() => {
    if (typeof window.__rejectClipboard !== 'function') return false;
    window.__rejectClipboard(new Error('synthetic clipboard permission denial'));
    return true;
  })()`), true, 'the pending Clipboard API request can be rejected deterministically');
  await waitFor(
    `window.__fallbackCapture?.command === 'copy'`,
    5_000,
    'selection fallback after async clipboard denial',
  );
  await waitFor(
    `(() => {
      const status = document.querySelector('.md-code-head [role="status"]')?.textContent.trim() ?? '';
      return status.length > 0 && status === window.__copySuccessLabel;
    })()`,
    5_000,
    'fallback success to be announced in the current locale',
  );
  const fallbackCopy = await evalJsStrict(`(() => ({
    capture: window.__fallbackCapture,
    expected: document.querySelector('.md-code pre code')?.textContent ?? null,
    status: document.querySelector('.md-code-head [role="status"]')?.textContent.trim() ?? '',
    buttonLabel: document.querySelector('[data-testid="copy-code-button"]')?.getAttribute('aria-label') ?? '',
    focusRestored: document.activeElement?.getAttribute('data-testid') === 'copy-code-button'
  }))()`);
  assert.equal(fallbackCopy.capture.value, fallbackCopy.expected, 'fallback selects the exact code text');
  assert.equal(fallbackCopy.capture.start, 0, 'fallback selects from the first character');
  assert.equal(fallbackCopy.capture.end, fallbackCopy.expected.length, 'fallback selects through the final character');
  assert.equal(fallbackCopy.status, clipboardCopy.status, 'fallback reports the same localized success state');
  assert.equal(fallbackCopy.buttonLabel, clipboardCopy.status, 'fallback exposes the localized result on the button');
  assert.equal(fallbackCopy.focusRestored, true, 'fallback restores focus to the copy control');

  await evalJsStrict(`(() => {
    const clipboard = window.__originalClipboardDescriptor;
    if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
    else delete navigator.clipboard;
    const execCommand = window.__originalExecCommandDescriptor;
    if (execCommand) Object.defineProperty(document, 'execCommand', execCommand);
    else delete document.execCommand;
    delete window.__clipboardOverridesInstalled;
    return true;
  })()`);
});
