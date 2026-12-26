import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { processGroupExists, signalAppProcessTree as signalProcessTree, waitForExit, waitForProcessGroupExit } from './process-tree.mjs';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { readDevToolsPort } from './cdp-active-port.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const FIXTURE = path.join(REPO, 'tests', 'fixtures', 'agent-teams-v3-professional-v1-harness.tsx');
const HAS_DISPLAY = Boolean(process.env.DISPLAY);
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-teams-v3-'));
const profile = path.join(tmpDir, 'profile');
fs.mkdirSync(profile, { recursive: true });
let child = null;
let ws = null;
let cdpPort = null;
let childError = null;
let childExit = null;
let stderr = '';
let id = 0;
const pending = new Map();
const exceptions = [];

function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const requestId = ++id;
    const timer = setTimeout(() => { pending.delete(requestId); reject(new Error('CDP timeout: ' + method)); }, 15000);
    pending.set(requestId, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(message.error.message ?? JSON.stringify(message.error)));
      resolve(message.result ?? {});
    });
    ws.send(JSON.stringify({ id: requestId, method, params }));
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
    catch (error) { last = String(error).slice(0, 250); }
    await new Promise((resolve) => setTimeout(resolve, 180));
  }
  throw new Error('Timed out waiting for ' + label + '; last=' + JSON.stringify(last));
}

async function launch() {
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'teams-v3-electron', version: '0.0.0', private: true, main: 'main.js' }));
  fs.writeFileSync(path.join(tmpDir, 'main.js'), [
    "const { app, BrowserWindow } = require('electron');",
    "const path = require('node:path');",
    "app.whenReady().then(() => {",
    "  const win = new BrowserWindow({ width: 1440, height: 900, webPreferences: { contextIsolation: true, nodeIntegration: false } });",
    "  win.loadFile(path.join(__dirname, 'harness.html'));",
    "});"
  ].join('\n'));
  fs.writeFileSync(path.join(tmpDir, 'harness.html'), [
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Agent Teams v3 acceptance</title><link rel="stylesheet" href="./bundle.css">',
    '<div id="root"></div><script src="./bundle.js"></script>'
  ].join('\n'));
  await build({
    entryPoints: [FIXTURE], bundle: true, format: 'iife', platform: 'browser',
    jsx: 'automatic', outfile: path.join(tmpDir, 'bundle.js'),
    define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning',
  });
  assert.ok(fs.existsSync(path.join(tmpDir, 'bundle.css')), 'route CSS is included');
  fs.rmSync(path.join(profile, 'DevToolsActivePort'), { force: true });
  childError = null; childExit = null; stderr = ''; cdpPort = null;
  child = spawn(ELECTRON, [tmpDir, '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + profile], {
    cwd: tmpDir, detached: process.platform !== 'win32',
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
    cdpPort = cdpPort ?? readDevToolsPort(profile);
    if (cdpPort !== null) {
      try {
        const response = await fetch('http://127.0.0.1:' + cdpPort + '/json/list');
        if (response.ok) {
          const targets = await response.json();
          lastTargets = Array.isArray(targets) ? targets.slice(0, 6).map((item) => ({ type: item.type, url: item.url })) : [];
          page = Array.isArray(targets) ? targets.find((item) => item.type === 'page' && item.url.includes('harness.html')) : null;
        }
      } catch { /* Electron is still publishing its DevTools endpoint. */ }
    }
    if (!page) await new Promise((resolve) => setTimeout(resolve, 300));
  }
  if (!page) throw new Error('Electron harness failed; port=' + (cdpPort ?? 'none') + '; spawn=' + (childError ?? 'none') + '; exit=' + JSON.stringify(childExit) + '; targets=' + JSON.stringify(lastTargets) + '; stderr=' + stderr.slice(-2200));
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP WebSocket failed'));
    ws.onclose = () => {
      for (const [requestId, handler] of pending) {
        handler({ error: { message: 'CDP websocket closed before Agent Teams evaluation completed (' + requestId + ')' } });
      }
      pending.clear();
    };
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') exceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1000));
      if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); }
    };
  });
  await cdp('Runtime.enable');
  await waitFor('typeof window.__mountAgentTeamsV3 === "function"', 'fixture mount');
  assert.equal(await evaluate('window.__mountAgentTeamsV3()'), true);
  await waitFor('document.querySelectorAll("[data-testid=teams-v3-team-tab]").length === 2', 'team tabs');
}

async function stop() {
  if (ws) { try { ws.close(); } catch { /* closed */ } ws = null; }
  for (const [requestId, handler] of pending) {
    handler({ error: { message: 'CDP session closed during Agent Teams teardown (' + requestId + ')' } });
  }
  pending.clear();
  if (!child) return;
  const proc = child; child = null;
  const pid = proc.pid;
  signalProcessTree(proc, 'SIGTERM');
  const [leaderExited, groupExited] = await Promise.all([
    waitForExit(proc, 5000),
    waitForProcessGroupExit(pid, 5000),
  ]);
  if (!leaderExited || !groupExited) {
    signalProcessTree(proc, 'SIGKILL');
    const [leaderKilled, groupKilled] = await Promise.all([
      waitForExit(proc, 5000),
      waitForProcessGroupExit(pid, 5000),
    ]);
    if (!leaderKilled || !groupKilled) {
      throw new Error('Agent Teams Electron process tree did not exit after SIGTERM/SIGKILL; ' +
        'pid=' + (pid ?? 'unknown') + '; leaderExitCode=' + proc.exitCode +
        '; leaderSignal=' + proc.signalCode + '; groupStillExists=' + processGroupExists(pid));
    }
  }
}

async function capture({ width, height, mobile, name }) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await new Promise((resolve) => setTimeout(resolve, 150));
  const metrics = await evaluate('(() => { const r=document.querySelector("[data-testid=teams-v3-workspace]"); const p=r?.querySelector("[data-testid=teams-v3-team-panel]"); const nav=r?.querySelector('[data-testid=teams-v3-team-tabs]'); const teamTabRects=[...(nav?.querySelectorAll('[role=tab]')??[])].map((tab)=>{const b=tab.getBoundingClientRect();return {left:Math.round(b.left),right:Math.round(b.right),width:Math.round(b.width),scrollWidth:tab.scrollWidth,clientWidth:tab.clientWidth};}); return { rootTag:r?.tagName??null, mainCount:document.querySelectorAll("main").length, rootWidth:r?.clientWidth??0, rootScrollWidth:r?.scrollWidth??0, panelWidth:p?.clientWidth??0, panelScrollWidth:p?.scrollWidth??0, tabs:r?.querySelectorAll("[role=tab]").length??0, tabsListWidth:nav?.clientWidth??0, tabsListScrollWidth:nav?.scrollWidth??0, teamTabRects, members:r?.querySelectorAll(".teams-v3-member").length??0, waves:r?.querySelectorAll(".teams-v3-wave").length??0, panes:r?.querySelectorAll(".teams-v3-pane").length??0, challenges:r?.querySelectorAll(".teams-v3-challenge").length??0, activity:r?.querySelectorAll(".teams-v3-activity-entry").length??0, sessions:r?.querySelectorAll(".teams-v3-session").length??0 }; })()');
  assert.ok(metrics.rootWidth > 0 && metrics.panelWidth > 0, 'route and selected panel render');
  assert.equal(metrics.rootTag, 'MAIN', 'Agent Teams is exposed as the primary main landmark');
  assert.equal(metrics.mainCount, 1, 'Agent Teams exposes exactly one main landmark');
  for (const key of ['tabs','members','waves','panes','challenges','activity','sessions']) assert.ok(metrics[key] > 0, key + ' are present');
  assert.ok(metrics.tabsListScrollWidth <= metrics.tabsListWidth + 1, 'team tab list has no hidden horizontal strip at ' + width + ': ' + JSON.stringify(metrics));
  assert.ok(metrics.teamTabRects.every((tab) => tab.left >= 0 && tab.right <= width + 1 && tab.scrollWidth <= tab.clientWidth + 1), 'every team tab is fully visible at ' + width + ': ' + JSON.stringify(metrics));
  assert.ok(metrics.rootScrollWidth <= metrics.rootWidth + 1, 'no route overflow at ' + width + ': ' + JSON.stringify(metrics));
  assert.ok(metrics.panelScrollWidth <= metrics.panelWidth + 1, 'no team panel overflow at ' + width + ': ' + JSON.stringify(metrics));
  if (process.env.AGENT_TEAMS_V3_EVIDENCE === '1') {
    const image = await cdp('Page.captureScreenshot', { format: 'png' });
    const dir = path.join(REPO, 'artifacts', 'ui-acceptance', 'agent-teams-v3');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), Buffer.from(image.data, 'base64'));
  }
  return { ...metrics, width, height, screenshot: name };
}

test.before(async () => { if (HAS_DISPLAY) await launch(); });
test.after(async () => {
  let teardownComplete = false;
  try {
    await stop();
    teardownComplete = true;
  } finally {
    if (teardownComplete) fs.rmSync(tmpDir, { recursive: true, force: true });
    else console.error('[agent-teams Electron] preserving temporary profile because process-group teardown did not complete: ' + tmpDir);
  }
  assert.equal(exceptions.length, 0, 'renderer exceptions: ' + exceptions.slice(0, 4).join('\\n'));
});

test('Agent Teams v3 supports keyboard team switching and fits desktop and mobile', { skip: !HAS_DISPLAY }, async () => {
  assert.ok(await evaluate('document.body.textContent.includes("Release readiness")'));
  const sessionDisplay = await evaluate('(() => { const code=document.querySelector(".teams-v3-session code"); return { value:code?.textContent??null, rawIdVisible:document.body.textContent?.includes("session-local-001")??false }; })()');
  assert.ok([
    'Session identifier redacted',
    'Identificador de sesión oculto',
    'Identifiant de session masqué',
    'セッション識別子は非表示です',
    'Đã ẩn mã định danh phiên',
    '会话标识已隐藏',
  ].includes(sessionDisplay.value), 'background session identifier uses localized redaction copy: ' + String(sessionDisplay.value));
  assert.equal(sessionDisplay.rawIdVisible, false, 'raw background session identifier never appears in visible page text');
  const paneLogDisplay = await evaluate('(() => { const pre=document.querySelector(".teams-v3-pane pre"); const text=pre?.textContent??""; const body=document.body.textContent??""; return { text, rawBearerVisible:body.includes("pane-secret-fixture-2026"), rawGitHubTokenVisible:body.includes("ghp_abcdefghijklmnopqrstuvwxyz123456") }; })()');
  assert.ok(paneLogDisplay.text.includes('<redacted>'), 'pane log credential is replaced by the shared redaction marker');
  assert.equal(paneLogDisplay.rawBearerVisible, false, 'raw bearer fixture secret never appears in the rendered document');
  assert.equal(paneLogDisplay.rawGitHubTokenVisible, false, 'raw GitHub token fixture never appears in the rendered document');
  const challengeBody = await evaluate('document.querySelector(".teams-v3-challenge p:last-child")?.textContent??""');
  const activityBodies = await evaluate('[...document.querySelectorAll(".teams-v3-activity-entry p")].map((item)=>item.textContent??"")');
  const dynamicText = await evaluate('document.body.textContent??""');
  assert.equal(challengeBody, '<redacted>', 'challenge body uses the shared credential display redactor');
  assert.ok(activityBodies.includes('<redacted>'), 'activity/conversation body uses the shared credential display redactor');
  assert.equal(dynamicText.includes('challenge-secret-fixture-2026'), false, 'challenge bearer secret never appears in rendered document text');
  assert.equal(dynamicText.includes('activity-secret-fixture-2026'), false, 'activity API-key fixture never appears in rendered document text');
  assert.equal(await evaluate('(() => { const tabs=[...document.querySelectorAll("[data-testid=teams-v3-team-tab]")]; const target=tabs[1]; if(!target)return false; target.click(); return true; })()'), true);
  await waitFor('document.querySelectorAll("[data-testid=teams-v3-team-tab]")[1]?.getAttribute("aria-selected")==="true"', 'select second team');
  assert.equal(await evaluate('document.querySelector("[data-testid=teams-v3-team-panel] h3")?.textContent'), 'Documentation review');
  await evaluate('document.querySelectorAll("[data-testid=teams-v3-team-tab]")[1]?.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowLeft",bubbles:true}))');
  await waitFor('document.querySelectorAll("[data-testid=teams-v3-team-tab]")[0]?.getAttribute("aria-selected")==="true"', 'ArrowLeft team switch');
  const desktop = await capture({ width: 1440, height: 900, mobile: false, name: 'agent-teams-v3-desktop-1440x900.png' });
  const phone = await capture({ width: 390, height: 844, mobile: true, name: 'agent-teams-v3-phone-390x844.png' });
  if (process.env.AGENT_TEAMS_V3_EVIDENCE === '1') {
    const dir = path.join(REPO, 'artifacts', 'ui-acceptance', 'agent-teams-v3');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'agent-teams-v3-evidence.json'), JSON.stringify({
      revision: process.env.AGENT_TEAMS_V3_HEAD_SHA,
      assertions: { teamSwitchWorks: true, arrowKeyNavigationWorks: true, noHorizontalOverflow: true, operationsPanelsPresent: true },
      viewports: { desktop, phone },
    }, null, 2) + '\n');
  }

  // A valid team can have no waves yet. Exercise the real renderer with that
  // snapshot so the UI never fabricates "Wave 1/0" for dashboards, members,
  // or background sessions.
  await evaluate('window.__agentTeamsV3ShowEmptyWaves?.(); document.querySelector("[data-testid=teams-v3-refresh]")?.click()');
  await waitFor('document.querySelector("[data-testid=teams-v3-workspace]")?.getAttribute("aria-busy") === "false" && document.querySelector("[aria-labelledby=teams-v3-waves-title] .teams-v3-section-empty")?.textContent?.length > 0', 'empty wave dashboard');
  const emptyWaveState = await evaluate('(() => { const body=document.body.textContent??""; const waveEmpty=document.querySelector("[aria-labelledby=teams-v3-waves-title] .teams-v3-section-empty")?.textContent??""; const memberMeta=[...document.querySelectorAll(".teams-v3-member-meta")].map((item)=>item.textContent??"").join(" "); const sessionMeta=[...document.querySelectorAll(".teams-v3-session small")].map((item)=>item.textContent??"").join(" "); return { waveCount:document.querySelectorAll(".teams-v3-wave").length, waveEmpty, memberMeta, sessionMeta, hasSyntheticOneOfZero:body.includes("Wave 1/0") }; })()');
  const noWaveLabels = [
    'No waves yet',
    'Aún no hay waves',
    'Aucune wave pour le moment',
    'Wave はまだありません',
    'Chưa có wave nào',
    '暂无 Wave',
  ];
  assert.equal(emptyWaveState.waveCount, 0, 'empty-wave dashboard does not invent a wave row');
  assert.ok(noWaveLabels.includes(emptyWaveState.waveEmpty), 'empty-wave dashboard uses one of the six supported localized labels');
  assert.equal(emptyWaveState.memberMeta.includes('Wave 1'), false, 'member metadata does not invent current wave one');
  assert.ok(emptyWaveState.sessionMeta.includes(emptyWaveState.waveEmpty), 'background session shows the same localized no-wave state');
  assert.equal(emptyWaveState.hasSyntheticOneOfZero, false, 'dashboard never displays Wave 1/0');
  await evaluate('window.__agentTeamsV3RestoreDashboard?.(); document.querySelector("[data-testid=teams-v3-refresh]")?.click()');
  await waitFor('document.querySelectorAll("[data-testid=teams-v3-team-tab]").length === 2 && document.querySelector("[data-testid=teams-v3-workspace]")?.getAttribute("aria-busy") === "false"', 'restore original dashboard fixture');

  // Missing IPC must produce a localized error, never a false empty-state
  // claim that the account simply has no teams. The failed promise can settle
  // within the same event turn, so do not assert on the transient busy frame.
  await evaluate('window.openBot = {}; document.querySelector("[data-testid=teams-v3-refresh]")?.click()');
  await waitFor('document.querySelector("[data-testid=teams-v3-error]")?.textContent?.length > 0 && document.querySelector("[data-testid=teams-v3-workspace]")?.getAttribute("aria-busy") === "false"', 'missing IPC error');
  assert.equal(await evaluate('!!document.querySelector("[data-testid=teams-v3-empty]")'), false, 'missing IPC is not shown as a valid empty workspace');
  assert.equal(await evaluate('document.querySelectorAll("[data-testid=teams-v3-team-tab]").length'), 2, 'stale snapshot remains visible during IPC failure');

  // A valid top-level identity must not allow malformed nested IPC to reach
  // the renderer's .map/.length consumers.
  await evaluate('window.openBot = { agentTeamsV3Dashboard: async () => new Promise((resolve) => setTimeout(() => resolve([{ teamId: "malformed", teamName: "Malformed", goal: "invalid nested snapshot", status: "active", leadName: "Lead", leadMode: "delegate", primitives: ["team-create", "task-spawn", "send-message", "task-lifecycle", "file-lock", "dependency-wave", "lead-control"], leadBoard: null }]), 30)) }; document.querySelector("[data-testid=teams-v3-refresh]")?.click()');
  await waitFor('document.querySelector("[data-testid=teams-v3-workspace]")?.getAttribute("aria-busy") === "true"', 'malformed IPC refresh starts');
  await waitFor("document.querySelector('[data-testid=teams-v3-error]')?.textContent?.length > 0 && document.querySelector('[data-testid=teams-v3-workspace]')?.getAttribute('aria-busy') === 'false'", 'malformed nested dashboard error');
  assert.equal(await evaluate('!!document.querySelector("[data-testid=teams-v3-empty]")'), false, 'malformed nested IPC is not shown as a valid empty workspace');
  assert.equal(await evaluate('document.querySelectorAll("[data-testid=teams-v3-team-tab]").length'), 2, 'previous valid dashboard remains visible when nested IPC data is malformed');
});