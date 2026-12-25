import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';
import { readDevToolsPort } from './cdp-active-port.mjs';
import { createCdpHarness, isEvalBusy } from './cdp-wait.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const APP_DIR = path.join(REPO, 'apps', 'desktop');
const JS_TIMEOUT_MS = 15_000;
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const profileRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-tools-inventory-smoke-'));
const userDataDir = path.join(profileRoot, 'profile');
const xdgDir = path.join(profileRoot, 'xdg');
fs.mkdirSync(userDataDir, { recursive: true });
fs.mkdirSync(xdgDir, { recursive: true });

let child = null;
let ws = null;
let cdp = null;
const pageExceptions = [];

const selector = (testId) => JSON.stringify('[data-testid="' + testId + '"]');

async function evalJs(expression) {
  assert.ok(cdp, 'CDP must be connected before evaluation');
  return cdp.evalJsStrict(expression, JS_TIMEOUT_MS);
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await cdp.evalJs(expression);
      if (!isEvalBusy(last) && last) return last;
    } catch {
      // React may be applying a state update or Electron may be navigating.
    }
    await sleep(250);
  }
  throw new Error('timed out waiting for ' + label + '; last value: ' + String(last));
}

async function attachCdp() {
  const portDeadline = Date.now() + CDP_DEADLINE_MS;
  let port = null;
  while (Date.now() < portDeadline) {
    port = readDevToolsPort(userDataDir);
    if (port !== null) break;
    await sleep(250);
  }
  assert.ok(port, 'Electron did not publish DevToolsActivePort');

  const pageDeadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  while (Date.now() < pageDeadline) {
    try {
      const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      const page = targets.find((target) => target.type === 'page' && target.url.includes('index.html'));
      if (page) { pageUrl = page.webSocketDebuggerUrl; break; }
    } catch {
      // Chromium can publish DevToolsActivePort before its page target is ready.
    }
    await sleep(250);
  }
  assert.ok(pageUrl, 'Electron index.html page target did not appear');

  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('Tools inventory CDP websocket failed')), { once: true });
  });
  cdp = createCdpHarness((message) => ws.send(message), { evaluateTimeoutMs: JS_TIMEOUT_MS });
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1_000));
      return;
    }
    cdp.handleMessage(message);
  });
  await cdp.cdpCall('Runtime.enable', {}, 15_000);
  await cdp.waitFor('document.getElementById("root")?.children.length > 0', 30_000, 'React root to mount');
}

async function launchApp() {
  assert.ok(fs.existsSync(ELECTRON), 'Electron binary missing at ' + ELECTRON);
  child = spawn(ELECTRON, ['.', '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + userDataDir], {
    cwd: APP_DIR,
    detached: process.platform !== 'win32',
    env: { ...process.env, XDG_CONFIG_HOME: xdgDir, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => {});
  await attachCdp();
}

async function clickTestId(testId) {
  return evalJs('(() => { const element = document.querySelector(' + selector(testId)
    + '); if (!element || element.disabled || element.getAttribute("aria-disabled") === "true") return false; element.click(); return true; })()');
}

async function setViewport(width, height, mobile) {
  await cdp.cdpCall('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(300);
  await waitFor('window.innerWidth === ' + width + ' && window.innerHeight === ' + height, 5_000, width + 'x' + height + ' viewport');
}

async function captureVisualEvidence(fileName) {
  if (process.env.UI_VISUAL_EVIDENCE !== '1') return;
  await cdp.cdpCall('Page.enable');
  const result = await cdp.cdpCall('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  assert.ok(result?.data, 'Chromium must return screenshot bytes for ' + fileName);
  const directory = path.join(REPO, 'artifacts', 'ui-acceptance');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, fileName), Buffer.from(result.data, 'base64'));
}

async function readInventory() {
  return evalJs('(() => {'
    + 'const root=document.querySelector(' + selector('tools-view') + ');'
    + 'if(!root)return null;'
    + 'const nav=root.querySelector(' + selector('tools-pagination-top') + ');'
    + 'const rows=[...root.querySelectorAll("[data-testid^=\\\"tool-row-\\\"]")];'
    + 'const skills=[...root.querySelectorAll("[data-testid^=\\\"skill-row-\\\"]")];'
    + 'const skillNav=root.querySelector(' + selector('skills-pagination') + ');'
    + 'const search=root.querySelector(' + selector('tools-search') + ');'
    + 'const showing=root.querySelector(' + selector('tools-showing-count') + ');'
    + 'const toggle=root.querySelector("[data-testid^=\\\"tool-toggle-\\\"]");'
    + 'return {rowCount:rows.length,visibleCount:Number(showing?.dataset.visibleCount||0),matchingCount:Number(showing?.dataset.matchingCount||0),skillRowCount:skills.length,page:Number(nav?.dataset.page||1),pageCount:Number(nav?.dataset.pageCount||1),skillPage:Number(skillNav?.dataset.page||1),skillPageCount:Number(skillNav?.dataset.pageCount||1),'
    + 'previousAriaDisabled:nav?.querySelector(' + JSON.stringify('[data-testid="tools-pagination-top-previous"]') + ')?.getAttribute("aria-disabled") === "true",'
    + 'nextAriaDisabled:nav?.querySelector(' + JSON.stringify('[data-testid="tools-pagination-top-next"]') + ')?.getAttribute("aria-disabled") === "true",'
    + 'searchLabel:search?.getAttribute("aria-label")||"",toggleLabel:toggle?.getAttribute("aria-label")||"",'
    + 'pageText:nav?.querySelector(".tools-page-indicator")?.textContent.trim()||"",'
    + 'pageFits:root.scrollWidth<=root.clientWidth && document.documentElement.scrollWidth<=document.documentElement.clientWidth};'
    + '})()');
}

function processGroupExists(pid) {
  if (process.platform === 'win32') return false;
  try { process.kill(-pid, 0); return true; }
  catch (error) {
    if (error?.code === 'ESRCH') return false;
    if (error?.code === 'EPERM') return true;
    throw error;
  }
}

async function waitForExit(proc, timeoutMs) {
  if (proc.exitCode !== null || proc.signalCode !== null) return true;
  return new Promise((resolve) => {
    const onExit = () => { clearTimeout(timer); resolve(true); };
    const timer = setTimeout(() => { proc.removeListener('exit', onExit); resolve(false); }, timeoutMs);
    proc.once('exit', onExit);
    if (proc.exitCode !== null || proc.signalCode !== null) onExit();
  });
}

async function waitForProcessGroupExit(pid, timeoutMs) {
  if (process.platform === 'win32') return true;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!processGroupExists(pid)) return true;
    await sleep(100);
  }
  return !processGroupExists(pid);
}

function signalAppProcessTree(proc, signal) {
  if (!proc?.pid) return;
  try {
    if (process.platform === 'win32') {
      if (proc.exitCode === null && proc.signalCode === null) process.kill(proc.pid, signal);
    } else process.kill(-proc.pid, signal);
  } catch (error) {
    if (error?.code !== 'ESRCH') {
      try { proc.kill(signal); } catch { /* process may already be gone */ }
    }
  }
}

async function quitApp() {
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  cdp?.clearPending();
  cdp = null;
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
      throw new Error('Tools Electron process tree did not exit after SIGTERM/SIGKILL; ' +
        'pid=' + (pid ?? 'unknown') + '; leaderExitCode=' + proc.exitCode +
        '; leaderSignal=' + proc.signalCode + '; groupStillExists=' + processGroupExists(pid));
    }
  }
}

test.before(async () => {
  if (hasDisplay) await launchApp();
});

test.after(async () => {
  let teardownComplete = false;
  try {
    await quitApp();
    teardownComplete = true;
  } finally {
    if (teardownComplete) fs.rmSync(profileRoot, { recursive: true, force: true });
    else console.error('[tools Electron] preserving temporary profile because process-group teardown did not complete: ' + profileRoot);
  }
  assert.equal(pageExceptions.length, 0, 'Tools renderer threw: ' + pageExceptions.slice(0, 3).join('\\n'));
});

test('real Electron Tools inventory stays bounded and paginates accessibly on desktop and phone', { skip: !hasDisplay }, async () => {
  await waitFor('!!document.querySelector(".onboarding")', 30_000, 'first-run onboarding');
  assert.equal(await evalJs('(() => { const button=document.querySelector(".onboarding .row button.btn"); if(!button||button.disabled)return false; button.click(); return true; })()'), true,
    'create isolated sample bot');
  await waitFor('!document.querySelector(".onboarding") && !!document.querySelector(".chat-input textarea")', 30_000, 'chat after sample bot creation');
  assert.equal(await clickTestId('workspace-tools-toggle'), true, 'open Tools & Destinations navigation');
  assert.equal(await evalJs('(() => { const item=document.querySelector(' + JSON.stringify('[data-nav-key="tools"]') + '); if(!item)return false; item.click(); return true; })()'), true,
    'open the production Tools route');
  await waitFor('!!document.querySelector(' + selector('tools-view') + ') && !!document.querySelector(' + selector('tools-showing-count') + ') && !!document.querySelector("[data-testid^=\\\"tool-row-\\\"]") && !!document.querySelector(' + selector('tools-view') + ')?.querySelector("h3")',
    45_000, 'loaded Tools and Skills inventories');

  await setViewport(1440, 900, false);
  const first = await readInventory();
  assert.ok(first, 'Tools inventory root is mounted');
  assert.ok(first.pageCount > 1, 'the production catalogue must exercise more than one 40-row page: ' + JSON.stringify(first));
  assert.equal(first.page, 1, 'inventory opens at page one');
  assert.ok(first.rowCount > 0 && first.rowCount <= 40, 'no more than 40 tool rows render: ' + JSON.stringify(first));
  assert.equal(first.visibleCount, first.rowCount, 'visible count matches rows on page one');
  assert.ok(first.matchingCount >= first.visibleCount, 'filtered total includes the visible first page');
  assert.ok(first.skillRowCount <= 24, 'no more than 24 skill rows render: ' + JSON.stringify(first));
  if (first.skillPageCount > 1) {
    assert.equal(await clickTestId('skills-pagination-next'), true, 'navigate the Skills inventory');
    await waitFor('document.querySelector(' + selector('skills-pagination') + ')?.dataset.page === "2"', 5_000, 'second skill page');
    const secondSkills = await readInventory();
    assert.equal(secondSkills.skillPage, 2);
    assert.ok(secondSkills.skillRowCount <= 24, 'second Skills page remains bounded');
    assert.equal(await clickTestId('skills-pagination-previous'), true, 'return to the first Skills page');
    await waitFor('document.querySelector(' + selector('skills-pagination') + ')?.dataset.page === "1"', 5_000, 'first skill page');
  }
  assert.equal(first.previousAriaDisabled, true, 'previous is unavailable on first page but remains focusable');
  assert.equal(first.nextAriaDisabled, false, 'next is enabled while more pages exist');
  const firstBoundary = await evalJs('(() => { const b=document.querySelector(' + selector('tools-pagination-top-previous') + '); b.focus(); b.click(); return { focused:document.activeElement===b, page:document.querySelector(' + selector('tools-pagination-top') + ').dataset.page }; })()');
  assert.equal(firstBoundary.focused, true, 'first-page Previous retains focus after an unavailable activation');
  assert.equal(firstBoundary.page, '1', 'first-page Previous does not change the page');
  assert.ok(first.searchLabel, 'search has an accessible name');
  assert.ok(first.toggleLabel, 'the first tool toggle has an accessible name');
  assert.ok(first.pageText, 'page position is announced politely');
  assert.equal(first.pageFits, true, 'desktop Tools inventory has no horizontal overflow');
  await captureVisualEvidence('tools-inventory-desktop.png');

  assert.equal(await clickTestId('tools-pagination-top-next'), true, 'navigate to the next page');
  await waitFor('document.querySelector(' + selector('tools-pagination-top') + ')?.dataset.page === "2"', 5_000, 'second tool page');
  const second = await readInventory();
  assert.equal(second.page, 2);
  assert.ok(second.rowCount <= 40, 'second page remains bounded');
  assert.equal(second.visibleCount, second.rowCount, 'visible count matches rows on page two');

  for (let target = 3; target <= second.pageCount; target += 1) {
    assert.equal(await clickTestId('tools-pagination-top-next'), true, 'advance to page ' + target);
    await waitFor('document.querySelector(' + selector('tools-pagination-top') + ')?.dataset.page === ' + JSON.stringify(String(target)), 5_000, 'tool page ' + target);
  }
  const last = await readInventory();
  assert.equal(last.page, last.pageCount, 'navigation reaches the final page');
  assert.equal(last.nextAriaDisabled, true, 'next is unavailable on the final page but remains focusable');
  const lastBoundary = await evalJs('(() => { const b=document.querySelector(' + selector('tools-pagination-top-next') + '); b.focus(); b.click(); return { focused:document.activeElement===b, page:document.querySelector(' + selector('tools-pagination-top') + ').dataset.page }; })()');
  assert.equal(lastBoundary.focused, true, 'final-page Next retains focus after an unavailable activation');
  assert.equal(lastBoundary.page, String(last.pageCount), 'final-page Next does not change the page');
  assert.ok(last.rowCount > 0 && last.rowCount <= 40, 'final page is bounded and populated');
  assert.equal(last.visibleCount, last.rowCount, 'visible count matches rows on the final page');

  // Moving away from page one and then searching must always return to page one.
  const search = await evalJs('(() => { const input=document.querySelector(' + selector('tools-search') + '); if(!input)return false; const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set; setter.call(input,"file"); input.dispatchEvent(new Event("input",{bubbles:true})); return true; })()');
  assert.equal(search, true, 'search input accepts a filter query');
  await waitFor('(() => { const nav=document.querySelector(' + selector('tools-pagination-top') + '); return !nav || nav.dataset.page === "1"; })()', 5_000, 'search resets pagination');
  const filtered = await readInventory();
  assert.ok(filtered.rowCount <= 40, 'filtered results remain bounded');
  assert.equal(filtered.visibleCount, filtered.rowCount, 'filtered visible count matches the rendered page');
  assert.ok(filtered.matchingCount >= filtered.visibleCount, 'filtered match count covers the visible page');
  const clear = await evalJs('(() => { const input=document.querySelector(' + selector('tools-search') + '); if(!input)return false; const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set; setter.call(input,""); input.dispatchEvent(new Event("input",{bubbles:true})); return true; })()');
  assert.equal(clear, true, 'search can be cleared');
  await waitFor('document.querySelector(' + selector('tools-pagination-top') + ')?.dataset.pageCount === ' + JSON.stringify(String(first.pageCount)), 5_000, 'cleared search restores the full catalogue');

  await setViewport(390, 844, true);
  assert.equal(await evalJs('(() => { const sidebar=document.querySelector(' + selector('sidebar') + '); const toggle=document.querySelector(' + selector('sidebar-collapse-toggle') + '); if(!sidebar||!toggle)return false; if(!sidebar.classList.contains("collapsed"))toggle.click(); return true; })()'), true,
    'collapse sidebar for the phone viewport');
  await waitFor('document.querySelector(' + selector('sidebar') + ')?.classList.contains("collapsed")', 5_000, 'phone sidebar state');
  const phone = await readInventory();
  assert.ok(phone && phone.rowCount <= 40, 'phone still renders a bounded page');
  assert.equal(phone.visibleCount, phone.rowCount, 'phone visible count matches rendered rows');
  assert.equal(phone.pageFits, true, '390px Tools view does not overflow horizontally: ' + JSON.stringify(phone));
  await captureVisualEvidence('tools-inventory-mobile-390.png');
});
