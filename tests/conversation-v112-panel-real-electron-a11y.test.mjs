/**
 * Real Electron/Chromium accessibility-tree regression for Conversation v1.12.
 * Verifies the rendered AX roles and relationships, not only source markup.
 *
 * Runs under the repository's xvfb-run full test suite.
 */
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
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const hasDisplay = Boolean(process.env.DISPLAY);
const evidenceEnabled = process.env.CONVERSATION_V112_AX_EVIDENCE === '1';
const evidenceHeadSha = process.env.CONVERSATION_V112_AX_EVIDENCE_HEAD_SHA ?? '';
const evidenceDir = path.join(REPO, 'artifacts', 'ui-acceptance', 'conversation-v112-panel');
const evidenceStates = [];
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-conversation-v112-ax-'));
const profileDir = path.join(tempRoot, 'profile');
const bundlePath = path.join(tempRoot, 'bundle.js');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let child = null;
let childExit = null;
let childSpawnError = null;
let childStderr = '';
let ws = null;
let cdp = null;
const pageExceptions = [];

async function evalJs(expression) {
  return cdp.evalJsStrict(expression, 10_000);
}

async function waitFor(expression, timeoutMs, label) {
  return cdp.waitFor(expression, timeoutMs, label);
}

async function attachCdp() {
  const portDeadline = Date.now() + CDP_DEADLINE_MS;
  let port = null;
  while (Date.now() < portDeadline) {
    if (childSpawnError || childExit) break;
    port = readDevToolsPort(profileDir);
    if (port !== null) break;
    await sleep(250);
  }
  assert.ok(port, 'Conversation v1.12 Electron DevToolsActivePort did not appear');

  const pageDeadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  let lastTargets = [];
  while (Date.now() < pageDeadline) {
    try {
      const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      lastTargets = Array.isArray(targets)
        ? targets.slice(0, 8).map((target) => ({ type: target.type, url: target.url }))
        : [];
      const page = Array.isArray(targets)
        ? targets.find((target) => target.type === 'page' && target.url.includes('conversation-v112-a11y.html'))
        : null;
      if (page) {
        pageUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // Chromium may publish DevToolsActivePort before the page target exists.
    }
    await sleep(250);
  }
  assert.ok(pageUrl, 'Conversation v1.12 Electron fixture page did not appear: ' + JSON.stringify(lastTargets));

  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('Conversation v1.12 CDP websocket failed')), { once: true });
  });
  cdp = createCdpHarness((message) => ws.send(message), { evaluateTimeoutMs: 10_000 });
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1200));
      return;
    }
    cdp.handleMessage(message);
  });
  await cdp.cdpCall('Runtime.enable');
  await cdp.cdpCall('Page.enable');
  await cdp.cdpCall('Accessibility.enable');
  await waitFor('typeof window.__mountConversationV112Scenario === "function"', 20_000, 'Conversation v1.12 scenario mount');
}

async function launchElectron() {
  assert.ok(fs.existsSync(ELECTRON), 'Electron binary is installed');
  fs.mkdirSync(profileDir, { recursive: true });
  await build({
    entryPoints: [path.join(REPO, 'tests', 'fixtures', 'conversation-v112-panel-a11y-harness.tsx')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'chrome130',
    jsx: 'automatic',
    outfile: bundlePath,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });

  const css = fs.readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
  fs.writeFileSync(path.join(tempRoot, 'package.json'), JSON.stringify({
    name: 'open-bot-conversation-v112-a11y',
    private: true,
    version: '0.0.0',
    main: 'main.js',
  }), 'utf8');
  fs.writeFileSync(path.join(tempRoot, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1000,
    height: 750,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'conversation-v112-a11y.html'));
});
`, 'utf8');
  fs.writeFileSync(path.join(tempRoot, 'conversation-v112-a11y.html'), `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Conversation v1.12 accessibility fixture</title>
  <style>html,body,#root{width:100%;min-height:100%;margin:0}body{overflow-x:hidden}</style>
  <style>${css}</style>
</head>
<body><div id="root"></div><script src="./bundle.js"></script></body>
</html>`, 'utf8');

  childSpawnError = null;
  childExit = null;
  childStderr = '';
  child = spawn(ELECTRON, [
    tempRoot,
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profileDir,
  ], {
    cwd: tempRoot,
    detached: process.platform !== 'win32',
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.once('error', (error) => { childSpawnError = error.name + ': ' + error.message; });
  child.once('exit', (code, signal) => { childExit = { code, signal }; });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { childStderr = (childStderr + chunk).slice(-8_000); });
  await attachCdp();
}

async function axNodes() {
  const tree = await cdp.cdpCall('Accessibility.getFullAXTree');
  return (tree.nodes ?? []).filter((node) => !node.ignored);
}

function nodesWithRole(nodes, role) {
  return nodes.filter((node) => node.role?.value === role);
}

function axProperty(node, name) {
  return node.properties?.find((property) => property.name === name)?.value?.value;
}

async function captureEvidence(state) {
  if (!evidenceEnabled) return;
  assert.match(evidenceHeadSha, /^[0-9a-f]{40}$/, 'AX evidence is bound to the exact PR head');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const viewports = [
    { name: 'desktop-1440x900', width: 1440, height: 900, mobile: false },
    { name: 'mobile-390x844', width: 390, height: 844, mobile: true },
  ];
  for (const viewport of viewports) {
    await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: viewport.mobile,
    });
    const nodes = await axNodes();
    const screenshot = await cdp.cdpCall('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false,
    });
    assert.ok(screenshot.data, 'Chromium returned ' + state + ' screenshot');
    const baseName = state + '-' + viewport.name;
    fs.writeFileSync(path.join(evidenceDir, baseName + '.png'), Buffer.from(screenshot.data, 'base64'));
    const summary = nodes.map((node) => ({
      role: node.role?.value ?? '',
      name: node.name?.value ?? '',
      live: axProperty(node, 'live') ?? null,
      atomic: axProperty(node, 'atomic') ?? null,
      ignored: Boolean(node.ignored),
    }));
    fs.writeFileSync(path.join(evidenceDir, baseName + '-ax.json'), JSON.stringify(summary, null, 2) + '\\n');
    evidenceStates.push({
      state,
      viewport: viewport.name,
      width: viewport.width,
      height: viewport.height,
      axNodeCount: summary.length,
      statusCount: nodesWithRole(nodes, 'status').length,
      alertCount: nodesWithRole(nodes, 'alert').length,
      namedRegionCount: nodesWithRole(nodes, 'region').filter((node) => String(node.name?.value ?? '').trim()).length,
    });
  }
  await cdp.cdpCall('Emulation.clearDeviceMetricsOverride');
}

async function mountScenario(scenario) {
  assert.equal(
    await evalJs(`window.__mountConversationV112Scenario(${JSON.stringify(scenario)})`),
    true,
    'mount ' + scenario + ' Conversation v1.12 state',
  );
}

async function stopElectron() {
  if (ws) {
    try { ws.close(); } catch { /* already closed */ }
    ws = null;
  }
  cdp?.clearPending();
  if (!child) return;
  const process = child;
  child = null;
  signalAppProcessTree(process, 'SIGTERM');
  if (!(await waitForExit(process, 5_000))) {
    signalAppProcessTree(process, 'SIGKILL');
    await waitForProcessGroupExit(process.pid, 5_000);
  }
}

test.before(async () => {
  if (!hasDisplay) return;
  await launchElectron();
});

test.after(async () => {
  if (evidenceEnabled) {
    fs.mkdirSync(evidenceDir, { recursive: true });
    fs.writeFileSync(
      path.join(evidenceDir, 'conversation-v112-panel-evidence.json'),
      JSON.stringify({
        headSha: evidenceHeadSha,
        runtime: 'real Electron / Chromium DevTools Protocol',
        states: evidenceStates,
      }, null, 2) + '\n',
    );
  }
  await stopElectron();
  fs.rmSync(tempRoot, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, 'renderer exceptions: ' + pageExceptions.slice(0, 3).join('\n'));
});

test('Conversation v1.12 exposes loading/empty statuses, an error alert, and a named region in Chromium AX', { skip: !hasDisplay }, async () => {
  await mountScenario('loading');
  await waitFor('document.querySelector(".conv-v112-panel-shell [role=status]")?.textContent.trim().length > 0', 10_000, 'loading status DOM');
  let nodes = await axNodes();
  let statuses = nodesWithRole(nodes, 'status');
  assert.equal(statuses.length, 1, 'loading state has one status node in Chromium AX');
  assert.equal(axProperty(statuses[0], 'live'), 'polite', 'loading status is announced politely');
  await captureEvidence('loading');

  await mountScenario('error');
  await waitFor('document.querySelector(".conv-v112-panel [role=alert]")?.textContent.includes("Fixture load failed.")', 10_000, 'error alert DOM');
  nodes = await axNodes();
  const alerts = nodesWithRole(nodes, 'alert');
  assert.equal(alerts.length, 1, 'failed load has one alert node in Chromium AX');
  assert.equal(axProperty(alerts[0], 'live'), 'assertive', 'load error is announced assertively');
  assert.equal(
    await evalJs(`(() => {
      const alert = document.querySelector('.conv-v112-panel [role="alert"]');
      const retry = [...document.querySelectorAll('.conv-v112-panel button')].find((button) => button.textContent.trim().length > 0);
      return !!alert && !!retry && !alert.contains(retry);
    })()`),
    true,
    'retry remains outside the alert container',
  );
  assert.ok(
    nodesWithRole(nodes, 'button').some((node) => String(node.name?.value ?? '').trim().length > 0),
    'Retry is exposed as a named button in Chromium AX',
  );
  assert.equal(
    await evalJs(`(() => {
      const retry = document.querySelector('.conv-v112-panel button');
      if (!retry) return false;
      retry.click();
      return true;
    })()`),
    true,
    'Retry button can be activated',
  );
  assert.equal(await evalJs('window.__conversationV112RetryClicked === true'), true, 'Retry callback remains functional');
  await captureEvidence('error');

  await mountScenario('empty');
  await waitFor('document.querySelector(".conv-v112-panel-shell [role=status]")?.textContent.trim().length > 0', 10_000, 'empty status DOM');
  nodes = await axNodes();
  statuses = nodesWithRole(nodes, 'status');
  assert.equal(statuses.length, 1, 'empty state has one status node in Chromium AX');
  assert.equal(axProperty(statuses[0], 'live'), 'polite', 'empty status gets the implicit polite live setting');
  await captureEvidence('empty');

  await mountScenario('populated');
  await waitFor('document.querySelector(".conv-v112-panel[role=region] h2[id]") !== null', 10_000, 'named conversation region DOM');
  nodes = await axNodes();
  const regions = nodesWithRole(nodes, 'region');
  const region = regions.find((node) => String(node.name?.value ?? '').trim().length > 0);
  assert.ok(region, 'populated panel has a named region in Chromium AX');
  assert.equal(
    await evalJs(`(() => {
      const panel = document.querySelector('.conv-v112-panel[role="region"]');
      const heading = panel?.querySelector('h2[id]');
      return !!panel && !!heading && panel.getAttribute('aria-labelledby') === heading.id;
    })()`),
    true,
    'region label references its visible heading',
  );
  const headingText = await evalJs('document.querySelector(".conv-v112-panel h2")?.textContent.trim() ?? ""');
  assert.equal(region.name?.value, headingText, 'AX region name matches the visible heading');
  await captureEvidence('populated');
});
