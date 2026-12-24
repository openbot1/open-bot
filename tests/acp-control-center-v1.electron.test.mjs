import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { readDevToolsPort } from './cdp-active-port.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const ACP_REDACTION_MESSAGES = ['en', 'es', 'fr', 'ja', 'vi', 'zh'].map((locale) => {
  const dictionary = JSON.parse(fs.readFileSync(
    path.join(REPO, 'apps', 'desktop', 'src', 'renderer', 'i18n', 'locales', locale + '.json'),
    'utf8',
  ));
  return dictionary['acpControl.redactedError'];
}).filter((message) => typeof message === 'string' && message.length > 0);
const hasLocalizedRedaction = (value) => ACP_REDACTION_MESSAGES.some((message) => value.includes(message));
const FIXTURE = path.join(REPO, 'tests', 'fixtures', 'acp-control-center-v1-harness.tsx');
const HAS_DISPLAY = Boolean(process.env.DISPLAY);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-acp-control-v1-'));
const PROFILE = path.join(TMP, 'profile');
fs.mkdirSync(PROFILE, { recursive: true });
let child = null;
let ws = null;
let port = null;
let childError = null;
let childExit = null;
let stderr = '';
let nextId = 0;
const pending = new Map();
const exceptions = [];

function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(message.error.message ?? JSON.stringify(message.error)));
      resolve(message.result ?? {});
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error('Renderer exception: ' + JSON.stringify(result.exceptionDetails).slice(0, 700));
  return result.result?.value;
}

async function waitFor(expression, label, timeout = 20000) {
  const deadline = Date.now() + timeout;
  let last = null;
  while (Date.now() < deadline) {
    try { last = await evaluate(expression); if (last) return last; }
    catch (error) { last = String(error).slice(0, 220); }
    await new Promise((resolve) => setTimeout(resolve, 180));
  }
  throw new Error('Timed out waiting for ' + label + '; last=' + JSON.stringify(last));
}

async function launch() {
  fs.writeFileSync(path.join(TMP, 'package.json'), JSON.stringify({ name: 'acp-control-v1-electron', version: '0.0.0', private: true, main: 'main.js' }));
  fs.writeFileSync(path.join(TMP, 'main.js'), [
    "const { app, BrowserWindow } = require('electron');",
    "const path = require('node:path');",
    "app.whenReady().then(() => {",
    "  const win = new BrowserWindow({ width: 1440, height: 900, webPreferences: { contextIsolation: true, nodeIntegration: false } });",
    "  win.loadFile(path.join(__dirname, 'harness.html'));",
    "});",
  ].join('\n'));
  fs.writeFileSync(path.join(TMP, 'harness.html'), [
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>ACP Control Center acceptance</title><link rel="stylesheet" href="./bundle.css">',
    '<div id="root"></div><script src="./bundle.js"></script>',
  ].join('\n'));
  await build({
    entryPoints: [FIXTURE], bundle: true, format: 'iife', platform: 'browser',
    jsx: 'automatic', outfile: path.join(TMP, 'bundle.js'),
    define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning',
  });
  assert.ok(fs.existsSync(path.join(TMP, 'bundle.css')), 'component CSS is included');
  fs.rmSync(path.join(PROFILE, 'DevToolsActivePort'), { force: true });
  childError = null; childExit = null; stderr = ''; port = null;
  child = spawn(ELECTRON, [TMP, '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + PROFILE], {
    cwd: TMP, detached: process.platform !== 'win32',
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.once('error', (error) => { childError = error.name + ': ' + error.message; });
  child.once('exit', (code, signal) => { childExit = { code, signal }; });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-7000); });

  const deadline = Date.now() + 45000;
  let page = null;
  let lastTargets = [];
  while (Date.now() < deadline && !page && !childError && !childExit) {
    port = port ?? readDevToolsPort(PROFILE);
    if (port !== null) {
      try {
        const response = await fetch('http://127.0.0.1:' + port + '/json/list');
        if (response.ok) {
          const targets = await response.json();
          lastTargets = Array.isArray(targets) ? targets.slice(0, 6).map((item) => ({ type: item.type, url: item.url })) : [];
          page = Array.isArray(targets) ? targets.find((item) => item.type === 'page' && item.url.includes('harness.html')) : null;
        }
      } catch { /* Electron is still publishing DevTools. */ }
    }
    if (!page) await new Promise((resolve) => setTimeout(resolve, 300));
  }
  if (!page) throw new Error('Electron harness failed; port=' + (port ?? 'none') + '; spawn=' + (childError ?? 'none') + '; exit=' + JSON.stringify(childExit) + '; targets=' + JSON.stringify(lastTargets) + '; stderr=' + stderr.slice(-2200));
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP WebSocket failed'));
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') exceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1000));
      if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); }
    };
  });
  await cdp('Runtime.enable');
  await waitFor('typeof window.__mountAcpControlV1 === "function"', 'fixture mount');
  assert.equal(await evaluate('window.__mountAcpControlV1()'), true);
  await waitFor('document.querySelectorAll("[data-testid=acp-control-agent]").length === 2', 'two ACP agent cards');
}

async function stop() {
  if (ws) { try { ws.close(); } catch { /* closed */ } ws = null; }
  pending.clear();
  if (!child) return;
  const proc = child; child = null;
  const signal = (name) => {
    try {
      if (process.platform === 'win32') process.kill(proc.pid, name);
      else process.kill(-proc.pid, name);
    } catch { try { proc.kill(name); } catch { /* exited */ } }
  };
  if (proc.exitCode === null && proc.signalCode === null) signal('SIGTERM');
  const done = await new Promise((resolve) => {
    if (proc.exitCode !== null || proc.signalCode !== null) return resolve(true);
    const timer = setTimeout(() => resolve(false), 5000);
    proc.once('exit', () => { clearTimeout(timer); resolve(true); });
  });
  if (!done && proc.exitCode === null && proc.signalCode === null) {
    signal('SIGKILL');
    await new Promise((resolve) => { proc.once('exit', resolve); setTimeout(resolve, 5000); });
  }
}

async function capture({ width, height, mobile, name }) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await new Promise((resolve) => setTimeout(resolve, 180));
  const metrics = await evaluate('(() => { const root=document.querySelector("[data-testid=acp-control-view]"); return { viewport: document.documentElement.clientWidth, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight, mainTag: root?.tagName ?? null, mainCount: document.querySelectorAll("main").length, pageScrollWidth: document.documentElement.scrollWidth, viewWidth: root?.clientWidth ?? 0, viewScrollWidth: root?.scrollWidth ?? 0, agents: root?.querySelectorAll("[data-testid=acp-control-agent]").length ?? 0, buttons: root?.querySelectorAll("button").length ?? 0, regions: root?.querySelectorAll("[role=region]").length ?? 0 }; })()');
  assert.equal(metrics.viewportWidth, width, 'renderer width matches requested viewport');
  assert.equal(metrics.viewportHeight, height, 'renderer height matches requested viewport');
  assert.ok(metrics.viewWidth > 0 && metrics.agents === 2, 'workspace and both agents render');
  assert.equal(metrics.mainTag, 'MAIN', 'ACP Control Center is exposed as the primary main landmark');
  assert.equal(metrics.mainCount, 1, 'ACP Control Center exposes exactly one main landmark');
  assert.ok(metrics.regions >= 1, 'named keyboard-scrollable report region is rendered at ' + width);
  assert.ok(metrics.pageScrollWidth <= metrics.viewport + 1, 'no page horizontal overflow at ' + width + ': ' + JSON.stringify(metrics));
  assert.ok(metrics.viewScrollWidth <= metrics.viewWidth + 1, 'no workspace overflow at ' + width + ': ' + JSON.stringify(metrics));
  if (process.env.ACP_CONTROL_V1_EVIDENCE === '1') {
    const image = await cdp('Page.captureScreenshot', { format: 'png' });
    const dir = path.join(REPO, 'artifacts', 'ui-acceptance', 'acp-control-v1');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), Buffer.from(image.data, 'base64'));
  }
  return { ...metrics, screenshot: name };
}

test.before(async () => { if (HAS_DISPLAY) await launch(); });
test.after(async () => {
  await stop();
  fs.rmSync(TMP, { recursive: true, force: true });
  assert.equal(exceptions.length, 0, 'renderer exceptions: ' + exceptions.slice(0, 4).join('\n'));
});

test('ACP Control Center is keyboard reachable, redacts errors and fits desktop/phone', { skip: !HAS_DISPLAY }, async () => {
  assert.ok(await evaluate('document.body.textContent.includes("Claude Code")'));
  const meterSemantics = await evaluate('(() => { const agent=document.querySelector("[data-testid=acp-control-agent]"); const rows=agent?.querySelectorAll(".budget-meter-row"); const numeric=rows?.[0]?.querySelector(".budget-meter-track"); const unavailable=rows?.[3]?.querySelector(".budget-meter-track"); return { numericRole:numeric?.getAttribute("role") ?? null, numericMin:numeric?.getAttribute("aria-valuemin") ?? null, numericMax:numeric?.getAttribute("aria-valuemax") ?? null, numericNow:numeric?.getAttribute("aria-valuenow") ?? null, unavailableRole:unavailable?.getAttribute("role") ?? null, unavailableLabel:unavailable?.getAttribute("aria-label") ?? null, unavailableMin:unavailable?.getAttribute("aria-valuemin") ?? null, unavailableMax:unavailable?.getAttribute("aria-valuemax") ?? null, unavailableNow:unavailable?.getAttribute("aria-valuenow") ?? null }; })()');
  assert.deepEqual(meterSemantics, {
    numericRole: 'meter', numericMin: '0', numericMax: '100', numericNow: '82',
    unavailableRole: null, unavailableLabel: null, unavailableMin: null, unavailableMax: null, unavailableNow: null,
  }, 'meters expose complete ARIA only when the usage fraction is known');
  await evaluate('document.querySelector("[data-testid=acp-control-back]")?.blur()');
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  const focused = await evaluate('({ tag: document.activeElement?.tagName, label: document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim() || "" })');
  assert.equal(focused.tag, 'BUTTON', 'Tab reaches a real button');
  assert.ok(focused.label.length > 0, 'focused button has an accessible name');

  // Capture the clean production surface before deliberately injecting
  // probe/action errors for the separate redaction assertions below.
  await evaluate('document.querySelector("[data-testid=acp-control-report-acp-claude]")?.click()');
  await waitFor('document.querySelector(".acp-control-table-scroll[role=region][tabindex=\\"0\\"]")?.querySelectorAll("tbody tr").length === 1', 'keyboard-scrollable ACP report table');
  const region = await evaluate('(() => { const el=document.querySelector(".acp-control-table-scroll[role=region]"); return { name:el?.getAttribute("aria-label") || "", tabIndex:el?.tabIndex ?? -1, rows:el?.querySelectorAll("tbody tr").length ?? 0 }; })()');
  assert.ok(region.name.length > 0 && region.tabIndex === 0 && region.rows === 1, 'report region has an accessible name, keyboard focus and a real row');

  const desktop = await capture({ width: 1440, height: 900, mobile: false, name: 'acp-control-desktop-1440x900.png' });
  const phone = await capture({ width: 390, height: 844, mobile: true, name: 'acp-control-phone-390x844.png' });

  await evaluate('document.querySelector("[data-testid=acp-control-discover]")?.click()');
  await waitFor('document.querySelector("[data-testid=acp-control-discovered]")?.textContent.includes("OpenCode")', 'discovered CLI card');
  const probeText = await evaluate('document.querySelector("[data-testid=acp-control-discovered]").textContent');
  assert.ok(hasLocalizedRedaction(probeText), 'probe output uses the selected locale redaction copy');
  assert.ok(!probeText.includes("sk-test_ABCDEFGHIJKLMNOPQRSTUV"), 'probe token is never rendered');

  await evaluate('document.querySelectorAll("[data-testid=acp-control-agent]")[1]?.querySelector(".acp-control-actions button:nth-child(2)")?.click()');
  await waitFor(`${JSON.stringify(ACP_REDACTION_MESSAGES)}.some((message) => document.querySelector("[data-testid=acp-control-error]")?.textContent.includes(message))`, 'localized redacted action error');
  const errorText = await evaluate('document.querySelector("[data-testid=acp-control-error]").textContent');
  assert.ok(!errorText.includes("sk-test_ABCDEFGHIJKLMNOPQRSTUV"), 'provider token is never rendered');

  // Missing preload methods must not look like successful mutations.
  await waitFor('!document.querySelectorAll("[data-testid=acp-control-agent]")[1]?.querySelector(".acp-control-actions button:nth-child(2)")?.disabled', 'start action unlocked');
  await evaluate('delete window.openBot["acp-control:start"]; delete window.openBot.startAcpControlAgent; document.querySelectorAll("[data-testid=acp-control-agent]")[1]?.querySelector(".acp-control-actions button:nth-child(2)")?.click()');
  await waitFor('document.querySelector("[data-testid=acp-control-error]")?.textContent.trim() === "Thao tác thất bại."', 'unavailable start method error');
  await waitFor('!document.querySelectorAll("[data-testid=acp-control-agent]")[1]?.querySelector(".acp-control-actions button:nth-child(3)")?.disabled', 'budget action unlocked');
  await evaluate('delete window.openBot["acp-control:set-budget"]; delete window.openBot.setAcpControlBudget; document.querySelectorAll("[data-testid=acp-control-agent]")[1]?.querySelector(".acp-control-actions button:nth-child(3)")?.click()');
  await waitFor('!!document.querySelectorAll("[data-testid=acp-control-agent]")[1]?.querySelector(".acp-control-budget-form")', 'budget editor');
  await evaluate('document.querySelectorAll("[data-testid=acp-control-agent]")[1]?.querySelector(".acp-control-budget-form button")?.click()');
  await waitFor('document.querySelector("[data-testid=acp-control-error]")?.textContent.trim() === "Thao tác thất bại." && !!document.querySelectorAll("[data-testid=acp-control-agent]")[1]?.querySelector(".acp-control-budget-form")', 'unavailable budget method error without closing editor');

  const ax = await cdp('Accessibility.getFullAXTree');
  const nodes = ax.nodes ?? [];
  const roles = [...new Set(nodes.map((node) => node.role?.value).filter(Boolean))].sort();
  const namedButtons = nodes.filter((node) => node.role?.value === 'button' && String(node.name?.value ?? '').trim().length > 0).length;
  const namedRegions = nodes.filter((node) => node.role?.value === 'region' && String(node.name?.value ?? '').trim().length > 0).length;
  assert.ok(roles.includes('heading'), 'AX tree contains headings');
  assert.ok(namedButtons >= 3, 'AX tree exposes named controls');
  assert.ok(namedRegions >= 1, 'AX tree exposes the named, keyboard-scrollable report region');
  assert.ok(roles.includes('alert'), 'AX tree exposes the error alert');
  assert.ok(roles.includes('status'), 'AX tree exposes status announcements');

  if (process.env.ACP_CONTROL_V1_EVIDENCE === '1') {
    const dir = path.join(REPO, 'artifacts', 'ui-acceptance', 'acp-control-v1');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'acp-control-v1-accessibility-tree.json'), JSON.stringify({
      roles, namedButtons, namedRegions, nodes: nodes.filter((node) => ['heading', 'button', 'alert', 'status', 'meter', 'region'].includes(node.role?.value)).map((node) => ({ role: node.role?.value, name: node.name?.value })),
      limitation: 'Automated Chromium accessibility-tree snapshot only; spoken NVDA, VoiceOver or Narrator acceptance requires human sign-off.',
    }, null, 2) + '\n');
    fs.writeFileSync(path.join(dir, 'acp-control-v1-evidence.json'), JSON.stringify({
      revision: process.env.ACP_CONTROL_V1_HEAD_SHA,
      assertions: {
        desktopViewportMatches: desktop.viewportWidth === 1440 && desktop.viewportHeight === 900,
        phoneViewportMatches: phone.viewportWidth === 390 && phone.viewportHeight === 844,
        noHorizontalOverflow: desktop.pageScrollWidth <= desktop.viewport + 1
          && desktop.viewScrollWidth <= desktop.viewWidth + 1
          && phone.pageScrollWidth <= phone.viewport + 1
          && phone.viewScrollWidth <= phone.viewWidth + 1,
        keyboardTabReachesNamedButton: focused.tag === 'BUTTON' && focused.label.length > 0,
        namedControlsVisibleInAX: namedButtons >= 3,
        alertAndStatusRolesPresent: roles.includes('alert') && roles.includes('status'),
        reportRegionNamedAndKeyboardScrollable: region.name.length > 0 && region.tabIndex === 0 && region.rows > 0,
        errorOutputRedacted: hasLocalizedRedaction(probeText)
          && !probeText.includes('sk-test_ABCDEFGHIJKLMNOPQRSTUV')
          && hasLocalizedRedaction(errorText)
          && !errorText.includes('sk-test_ABCDEFGHIJKLMNOPQRSTUV'),
      },
      acceptance: { automatedChromiumAXTree: true, spokenScreenReaderAcceptance: false },
      evidenceStates: {
        screenshots: 'Clean Control Center baseline with the usage report expanded, before injected error scenarios.',
        accessibilityTree: 'Captured after deliberate probe/action error redaction assertions.',
      },
      viewports: { desktop, phone },
    }, null, 2) + '\n');
  }
});
