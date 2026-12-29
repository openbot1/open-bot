import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';

const REPO = path.resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const CDP_PORT = 10400 + (process.pid % 300);
const hasDisplay = Boolean(process.env.DISPLAY);
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-permission-card-visual-'));
const htmlPath = path.join(tmpDir, 'permission-card-evidence.html');
let child = null;
let ws = null;
let nextId = 1;
const pending = new Map();

function cdpCall(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP command timed out: ${method}`));
    }, 15000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP ${method}: ${message.error.message ?? JSON.stringify(message.error)}`));
      resolve(message.result ?? {});
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

function evaluate(expression) {
  return cdpCall('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  }).then((result) => {
    if (result.exceptionDetails) throw new Error(`Renderer evaluation failed: ${JSON.stringify(result.exceptionDetails).slice(0, 700)}`);
    return result.result?.value;
  });
}

async function connectCdp() {
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      if (response.ok) {
        const pages = await response.json();
        const page = pages.find((item) => item.type === 'page' && item.url.includes('permission-card-evidence.html'));
        if (page) { pageUrl = page.webSocketDebuggerUrl; break; }
      }
    } catch {
      // Electron is still starting its DevTools endpoint.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.ok(pageUrl, `Electron CDP page did not appear within ${CDP_DEADLINE_MS / 1000}s`);
  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('Electron CDP websocket failed to open'));
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) {
        pending.get(message.id)(message);
        pending.delete(message.id);
      }
    };
  });
  await cdpCall('Runtime.enable');
  await cdpCall('Page.enable');
}

async function captureScreenshot(width, height, mobile, filename, outputDir) {
  await cdpCall('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile,
  });
  const screenshot = await cdpCall('Page.captureScreenshot', {
    format: 'png', captureBeyondViewport: false,
  });
  assert.ok(screenshot.data, 'Chromium returned screenshot bytes');
  fs.writeFileSync(path.join(outputDir, filename), Buffer.from(screenshot.data, 'base64'));
}

test('PermissionCard renders inspectable desktop and mobile screenshots from real Electron', {
  // Standard CI can provide DISPLAY for unrelated Electron tests; only the dedicated
  // evidence workflow supplies the exact head that this test must stamp into its manifest.
  skip: !hasDisplay || !process.env.OPENBOT_EVIDENCE_HEAD_SHA,
}, async () => {
  const revision = process.env.OPENBOT_EVIDENCE_HEAD_SHA;
  assert.match(revision ?? '', /^[0-9a-f]{40}$/, 'evidence must identify the exact PR head');
  const server = await createServer({
    configFile: false,
    root: REPO,
    plugins: [react()],
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const { default: PermissionCard } = await server.ssrLoadModule(
      '/apps/desktop/src/renderer/components/PermissionCard.tsx',
    );
    const markup = renderToStaticMarkup(React.createElement(
      React.Fragment,
      null,
      React.createElement(PermissionCard, {
        request: {
          requestId: 'permission-visual-a',
          botId: 'research-bot',
          engine: 'Codex',
          method: 'filesystem.write',
          detail: '/workspace/reports/quarterly-plan.md',
          allowable: true,
        },
        botName: 'Research Bot',
        onRespond: () => {},
      }),
      React.createElement(PermissionCard, {
        request: {
          requestId: 'permission-visual-b',
          botId: 'automation-bot',
          engine: 'ACP',
          method: 'shell.exec',
          allowable: false,
        },
        botName: 'Automation Bot',
        onRespond: () => {},
      }),
    ));
    const styles = fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
    fs.writeFileSync(htmlPath, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Open Bot — permission request accessibility evidence</title>
<style>${styles}
.permission-evidence { max-width: 980px; margin: 0 auto; padding: 32px; }
.permission-evidence h1 { margin: 0 0 8px; font-size: 24px; }
.permission-evidence .intro { margin: 0 0 24px; color: var(--text-dim); }
.permission-evidence .approval { margin: 0 0 16px; }
</style>
</head>
<body>
<main class="permission-evidence">
<h1>Permission requests</h1>
<p class="intro">Review the requested action and its context before choosing an outcome.</p>
<section aria-label="Pending permission requests">${markup}</section>
</main>
</body>
</html>`, 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({
      name: 'open-bot-permission-card-visual-evidence',
      version: '0.0.0',
      private: true,
      main: 'main.js',
    }), 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  window.loadFile(path.join(__dirname, 'permission-card-evidence.html'));
});
`, 'utf8');
    child = spawn(ELECTRON, [tmpDir, '--no-sandbox', `--remote-debugging-port=${CDP_PORT}`], {
      cwd: tmpDir,
      env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-3000); });
    await connectCdp();

    // A DevTools page target can appear before loadFile has parsed the full
    // document. Wait for the static SSR cards to be present before asserting
    // semantics or capturing screenshots.
    const renderDeadline = Date.now() + 10_000;
    let permissionCardsReady = false;
    while (!permissionCardsReady && Date.now() < renderDeadline) {
      permissionCardsReady = await evaluate(
        `document.readyState === 'complete' && document.querySelectorAll('.approval[role="alert"]').length === 2`,
      );
      if (!permissionCardsReady) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(
      permissionCardsReady,
      true,
      'Electron page must finish loading both PermissionCard alert regions before screenshot capture',
    );
    assert.equal(await evaluate(`document.body.textContent.includes('Research Bot') && document.body.textContent.includes('Codex') && document.body.textContent.includes('filesystem.write') && document.body.textContent.includes('Automation Bot') && document.body.textContent.includes('shell.exec')`), true);
    assert.equal(await evaluate(`document.querySelectorAll('.approval .btn.ok').length === 1 && document.querySelectorAll('.approval .btn.danger').length === 2`), true);

    const outputDir = path.join(REPO, 'artifacts', 'ui-acceptance', 'permission-card');
    fs.mkdirSync(outputDir, { recursive: true });
    await captureScreenshot(1440, 900, false, 'permission-card-desktop-1440x900.png', outputDir);
    await captureScreenshot(390, 844, true, 'permission-card-mobile-390x844.png', outputDir);
    await cdpCall('Emulation.clearDeviceMetricsOverride');
    fs.writeFileSync(path.join(outputDir, 'permission-card-evidence.json'), JSON.stringify({
      revision,
      runtime: 'real Electron / Chromium DevTools Protocol',
      component: 'PermissionCard',
      accessibleAlerts: 2,
      allowableActions: 1,
      denyActions: 2,
      screenshots: ['permission-card-desktop-1440x900.png', 'permission-card-mobile-390x844.png'],
      viewports: [{ width: 1440, height: 900 }, { width: 390, height: 844 }],
    }, null, 2) + '\n');
    assert.deepEqual(await evaluate(`({ alerts: document.querySelectorAll('.approval[role="alert"]').length, body: document.body.textContent.includes('Research Bot') })`), { alerts: 2, body: true });
  } finally {
    if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
    pending.clear();
    if (child) {
      const process = child;
      child = null;
      await new Promise((resolve) => {
        const timer = setTimeout(() => { process.kill('SIGKILL'); resolve(); }, 5000);
        process.once('exit', () => { clearTimeout(timer); resolve(); });
        process.kill('SIGTERM');
      });
    }
    if (server) await server.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
