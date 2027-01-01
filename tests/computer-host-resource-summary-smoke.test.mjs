/**
 * Real Electron production-route smoke for the Computers host resource summary.
 *
 * Verifies first-run sample bot -> sidebar Computers -> live host probe ->
 * semantic resource meters and responsive layout. The smoke does not create,
 * start, stop, or modify any bot-computer; it only reads the host probe/list/
 * scheduler queue from the isolated Electron profile.
 *
 * Set UI_VISUAL_EVIDENCE=1 to capture desktop and 390px PNGs for the
 * dedicated read-only artifact workflow.
 */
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
const profileRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-computers-host-smoke-'));
const userDataDir = path.join(profileRoot, 'profile');
const xdgDir = path.join(profileRoot, 'xdg');
fs.mkdirSync(userDataDir, { recursive: true });
fs.mkdirSync(xdgDir, { recursive: true });

let child = null;
let ws = null;
let cdp = null;
const pageExceptions = [];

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
      // Renderer may be navigating or waiting on host-probe IPC; retry to the step deadline.
    }
    await sleep(300);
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
  assert.ok(port, 'DevToolsActivePort did not appear within ' + (CDP_DEADLINE_MS / 1000) + 's');

  const pageDeadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  while (Date.now() < pageDeadline) {
    try {
      const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      const page = targets.find((target) => target.type === 'page' && target.url.includes('index.html'));
      if (page) {
        pageUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // Chromium may publish DevToolsActivePort before the page target is ready.
    }
    await sleep(300);
  }
  assert.ok(pageUrl, 'Electron index.html page target did not appear');

  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('Computers CDP websocket failed')), { once: true });
  });
  cdp = createCdpHarness((message) => ws.send(message), { evaluateTimeoutMs: JS_TIMEOUT_MS });
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1000));
      return;
    }
    cdp.handleMessage(message);
  });
  await cdp.cdpCall('Runtime.enable');
  await cdp.waitFor('document.getElementById("root")?.children.length > 0', 30_000, 'React root to mount');
}

async function launchApp() {
  child = spawn(
    ELECTRON,
    ['.', '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + userDataDir],
    {
      cwd: APP_DIR,
      env: {
        ...process.env,
        XDG_CONFIG_HOME: xdgDir,
        ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  child.stderr.on('data', () => {});
  await attachCdp();
}

async function clickTestId(testId) {
  const selector = JSON.stringify('[data-testid="' + testId + '"]');
  return evalJs('(() => { const element = document.querySelector(' + selector
    + '); if (!element || element.disabled) return false; element.click(); return true; })()');
}

async function captureVisualEvidence(fileName) {
  if (process.env.UI_VISUAL_EVIDENCE !== '1') return;
  await cdp.cdpCall('Page.enable');
  const result = await cdp.cdpCall('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  assert.ok(result?.data, 'Chromium must return PNG screenshot bytes for ' + fileName);
  const directory = path.join(REPO, 'artifacts', 'ui-acceptance');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, fileName), Buffer.from(result.data, 'base64'));
}

async function captureAccessibilityEvidence(fileName) {
  if (process.env.UI_VISUAL_EVIDENCE !== '1') return;
  await cdp.cdpCall('Accessibility.enable');
  const result = await cdp.cdpCall('Accessibility.getFullAXTree');
  const nodes = result.nodes ?? [];
  const statuses = nodes.filter((node) => node.role?.value === 'status');
  await cdp.cdpCall('DOM.enable');
  const documentNode = await cdp.cdpCall('DOM.getDocument', { depth: 0, pierce: true });
  const target = await cdp.cdpCall('DOM.querySelector', {
    nodeId: documentNode.root.nodeId,
    selector: '[data-testid="computers-loading-announcement"]',
  });
  assert.ok(target.nodeId, 'persistent Computers announcement element exists in the DOM');
  const described = await cdp.cdpCall('DOM.describeNode', { nodeId: target.nodeId });
  const announcementText = await evalJs('document.querySelector("[data-testid=\\\"computers-loading-announcement\\\"]")?.textContent.trim() ?? ""');
  assert.ok(announcementText.length > 0, 'Computers live region contains a non-empty loading announcement during the host probe');
  const statusNode = nodes.find((node) => node.backendDOMNodeId === described.node.backendNodeId);
  assert.equal(statusNode?.role?.value, 'status', 'the persistent Computers announcement maps to an AX status node');
  const property = (node, name) => node.properties?.find((item) => item.name === name)?.value?.value;
  assert.equal(property(statusNode, 'live'), 'polite', 'persistent status node uses polite announcements');
  assert.equal(property(statusNode, 'atomic'), true, 'persistent status node is atomic');
  const directory = path.join(REPO, 'artifacts', 'ui-acceptance');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, fileName), JSON.stringify({
    revision: process.env.OPENBOT_EVIDENCE_HEAD_SHA ?? null,
    runtime: 'real Electron / Chromium DevTools Protocol',
    statusNodeCount: statuses.length,
    announcementText,
    statusNode,
    nodes,
  }, null, 2) + '\n');
}

async function quitApp() {
  if (ws) {
    try { ws.close(); } catch { /* already closed */ }
    ws = null;
  }
  cdp?.clearPending();
  cdp = null;
  if (!child) return;
  const proc = child;
  child = null;
  if (proc.exitCode !== null || proc.signalCode !== null) return;
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  proc.kill('SIGTERM');
  const didExit = await Promise.race([exited.then(() => true), sleep(5_000).then(() => false)]);
  if (!didExit && proc.exitCode === null && proc.signalCode === null) {
    proc.kill('SIGKILL');
    await Promise.race([exited, sleep(2_000)]);
  }
}

test.before(async () => {
  if (!hasDisplay) return;
  await launchApp();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(profileRoot, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, 'Computers renderer threw: ' + pageExceptions.slice(0, 3).join('\n'));
});

test('real Electron Computers route renders host resources and responsive accessible meters', { skip: !hasDisplay }, async () => {
  await waitFor('!!document.querySelector(".onboarding")', 30_000, 'first-run onboarding');
  assert.equal(
    await evalJs('(() => { const button = document.querySelector(".onboarding .row button.btn"); if (!button || button.disabled) return false; button.click(); return true; })()'),
    true,
    'create sample bot in the isolated Electron profile',
  );
  await waitFor('!document.querySelector(".onboarding") && !!document.querySelector(".chat-input textarea")', 30_000, 'chat after sample bot creation');

  assert.equal(await clickTestId('workspace-tools-toggle'), true, 'open sidebar navigation');
  await waitFor('!!document.querySelector("[data-testid=\\"workspace-nav-scroll\\"]")', 10_000, 'sidebar navigation menu');
  assert.equal(
    await evalJs('(() => { const item = document.querySelector("[data-nav-key=\\"computers\\"]"); if (!item) return false; item.click(); return true; })()'),
    true,
    'open Computers from the production sidebar route',
  );
  // Capture the live announcement while the real host probe is pending,
  // rather than after the workspace settles and the status becomes empty.
  await waitFor('(() => { const node = document.querySelector("[data-testid=\\\"computers-loading-announcement\\\"]"); return !!node && !!node.textContent.trim(); })()',
    15_000, 'non-empty Computers loading announcement');
  await captureAccessibilityEvidence('computer-host-summary-ax-tree.json');
  await waitFor('!!document.querySelector("[data-testid=\\\"computer-host-summary\\\"]")'
    + ' && !!document.querySelector("[data-testid=\\\"computer-host-cpu\\\"]")'
    + ' && !!document.querySelector("[data-testid=\\\"computer-host-memory\\\"]")',
  45_000, 'real host probe and CPU/RAM metric columns');

  const workspace = await evalJs('(() => {'
    + 'const root = document.querySelector("[data-testid=\\\"computers-workspace\\\"]");'
    + 'if (!root) return null;'
    + 'const sections = [...root.querySelectorAll(".computers-view__section")];'
    + 'const hero = root.querySelector(".computers-view__hero");'
    + 'const tableRegions = [...root.querySelectorAll(".computers-view__table-wrap")];'
    + 'const metricGrid = root.querySelector(".computer-host-summary__grid");'
    + 'const metricColumns = [...(metricGrid?.querySelectorAll(".computer-host-summary__column") ?? [])];'
    + 'const backendList = root.querySelector(".computers-view__backend-list");'
    + 'const backendRows = [...(backendList?.querySelectorAll(":scope > li") ?? [])];'
    + 'return { heading: root.querySelector("h1")?.textContent.trim() ?? "",'
    + 'backendListName: backendList?.getAttribute("aria-label") ?? "",'
    + 'hero: !!hero, liveNote: !!root.querySelector(".computers-view__live-note"),'
    + 'sections: sections.length,'
    + 'sectionHeadingsNamed: sections.every((section) => { const id = section.getAttribute("aria-labelledby"); return !!id && !!document.getElementById(id); }),'
    + 'hasBackendRows: backendRows.length > 0,'
    + 'backendRowsComplete: backendRows.length > 0 && backendRows.every((row) => !!row.querySelector(".computers-view__backend-heading strong")?.textContent.trim() && !!row.querySelector(".computers-view__backend-status")?.textContent.trim() && !!row.querySelector("p")?.textContent.trim()),'
    + 'metricColumnCount: metricColumns.length,'
    + 'metricGridColumns: metricGrid ? getComputedStyle(metricGrid).gridTemplateColumns.trim().split(String.fromCharCode(32)).filter(Boolean).length : 0,'
    + 'legacyCardMarkupAbsent: !root.querySelector(".computers-view__backend-grid, .computer-host-summary__card"),'
    + 'tableRegionsNamed: tableRegions.every((region) => region.getAttribute("role") === "region" && region.tabIndex === 0 && !!region.getAttribute("aria-label")),'
    + 'rootFits: root.scrollWidth <= root.clientWidth };'
    + '})()');
  assert.ok(workspace, 'Computers route exposes a dedicated workspace root');
  assert.ok(workspace.heading.length > 0, 'workspace has a visible page heading');
  assert.equal(workspace.hero, true, 'workspace has a title and back-navigation hero');
  assert.equal(workspace.liveNote, true, 'refresh cadence remains visible');
  assert.ok(workspace.sections >= 4, 'host, backend, plan, queue and allocation surfaces are sectioned');
  assert.equal(workspace.sectionHeadingsNamed, true, 'each workspace section has an accessible named heading');
  assert.equal(workspace.hasBackendRows, true, 'backend availability is presented as compact inventory rows');
  assert.ok(workspace.backendListName.trim(), 'backend inventory list has an explicit accessible name');
  assert.equal(workspace.backendRowsComplete, true, 'each backend inventory row has a name, availability state and diagnostic detail');
  assert.equal(workspace.metricColumnCount, 4, 'host diagnostics use four flat resource metric columns');
  assert.equal(workspace.metricGridColumns, 4, 'desktop host metrics render in four columns');
  assert.equal(workspace.legacyCardMarkupAbsent, true, 'rejected repeated dashboard-card markup is absent');
  assert.equal(workspace.tableRegionsNamed, true, 'wide tables remain named and keyboard focusable');
  assert.equal(workspace.rootFits, true, 'desktop workspace has no horizontal overflow');


  const semantics = await evalJs('(() => {'
    + 'const root = document.querySelector("[data-testid=\\"computer-host-summary\\"]");'
    + 'if (!root) return null;'
    + 'const identity = root.querySelector(".computer-host-summary__identity h3")?.textContent.trim() ?? "";'
    + 'const columns = [...root.querySelectorAll(".computer-host-summary__column")];'
    + 'const meters = [...root.querySelectorAll("[role=\\"progressbar\\"]")];'
    + 'return { identityPresent: identity.length > 0, columnCount: columns.length,'
    + 'cpu: !!root.querySelector("[data-testid=\\"computer-host-cpu\\"]"),'
    + 'memory: !!root.querySelector("[data-testid=\\"computer-host-memory\\"]"),'
    + 'disks: !!root.querySelector("[data-testid=\\"computer-host-disks\\"]"),'
    + 'capabilities: !!root.querySelector("[data-testid=\\"computer-host-capabilities\\"]"),'
    + 'freshness: !!root.querySelector("[data-testid=\\"computer-host-freshness\\"]"),'
    + 'freshnessIsFresh: root.querySelector("[data-testid=\\"computer-host-freshness\\"]")?.getAttribute("data-stale") === "false",'
    + 'freshnessHasProbeTime: /\\d{1,2}\\D+\\d{1,2}/.test(root.querySelector("[data-testid=\\"computer-host-freshness\\"]")?.textContent || ""),'
    + 'memoryMeter: !!root.querySelector("[data-testid=\\"computer-host-memory-used\\"]"),'
    + 'metersAccessible: meters.length > 0 && meters.every((m) => m.getAttribute("aria-label")'
    + ' && m.getAttribute("aria-valuemin") === "0" && m.getAttribute("aria-valuemax") === "100"'
    + ' && Number.isFinite(Number(m.getAttribute("aria-valuenow")))'
    + ' && Number(m.getAttribute("aria-valuenow")) >= 0 && Number(m.getAttribute("aria-valuenow")) <= 100'
    + ' && m.getAttribute("aria-valuetext"))'
    + '};'
    + '})()');
  assert.deepEqual(semantics, {
    identityPresent: true,
    columnCount: 4,
    cpu: true,
    memory: true,
    disks: true,
    capabilities: true,
    freshness: true,
    freshnessIsFresh: true,
    freshnessHasProbeTime: true,
    memoryMeter: true,
    metersAccessible: true,
  }, 'real host probe renders four metric columns and bounded accessible resource meters');

  if (process.env.UI_VISUAL_EVIDENCE === '1') {
    await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await captureVisualEvidence('computer-host-summary-desktop.png');
  }

  await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  assert.equal(
    await evalJs('(() => { const sidebar = document.querySelector("[data-testid=\\\"sidebar\\\"]");'
      + 'const toggle = document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]");'
      + 'if (!sidebar || !toggle) return false; if (!sidebar.classList.contains("collapsed")) toggle.click(); return true; })()'),
    true,
    'compact the sidebar for the narrow viewport',
  );
  await waitFor('document.querySelector("[data-testid=\\\"sidebar\\\"]")?.classList.contains("collapsed")', 5_000, 'compact sidebar state');

  const layout = await evalJs('(() => {'
    + 'const root = document.querySelector("[data-testid=\\"computer-host-summary\\"]");'
    + 'const grid = root?.querySelector(".computer-host-summary__grid");'
    + 'if (!root || !grid) return null;'
    + 'return { columns: getComputedStyle(grid).gridTemplateColumns.trim().split(String.fromCharCode(32)).filter(Boolean).length,'
    + 'gridFits: grid.scrollWidth <= grid.clientWidth,'
    + 'summaryFits: root.scrollWidth <= root.clientWidth,'
    + 'pageFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth };'
    + '})()');
  assert.ok(layout && layout.columns === 1, '390px host summary should use one column; got ' + JSON.stringify(layout));
  assert.equal(layout.gridFits, true, 'host resource metrics must fit their columns at 390px: ' + JSON.stringify(layout));
  assert.equal(layout.summaryFits, true, 'host resource summary must not overflow at 390px: ' + JSON.stringify(layout));
  assert.equal(layout.pageFits, true, 'Computers page must not overflow horizontally at 390px: ' + JSON.stringify(layout));
  await captureVisualEvidence('computer-host-summary-mobile-390.png');

  // Planning is a read-only calculation: it does not create, start, stop or
  // otherwise mutate bot-computer resources. Exercise the real table route.
  assert.equal(await clickTestId('computers-plan-button'), true, 'calculate the read-only resource plan');
  await waitFor('!!document.querySelector("[data-testid=\\"computers-plan-table-wrap\\"] table")', 20_000, 'read-only plan table');

  const tableLayout = await evalJs('(() => {'
    + 'const region = document.querySelector("[data-testid=\\"computers-plan-table-wrap\\"]");'
    + 'const table = region?.querySelector("table");'
    + 'if (!region || !table) return null;'
    + 'return { role: region.getAttribute("role"), tabIndex: region.tabIndex,'
    + 'overflowX: getComputedStyle(region).overflowX,'
    + 'tableWidth: table.getBoundingClientRect().width, regionWidth: region.clientWidth,'
    + 'scrollWidth: region.scrollWidth, scrollLeft: region.scrollLeft,'
    + 'regionFitsParent: region.getBoundingClientRect().width <= region.parentElement.getBoundingClientRect().width + 1,'
    + 'pageFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,'
    + 'label: region.getAttribute("aria-label") };'
    + '})()');
  assert.ok(tableLayout, 'plan table has a responsive wrapper');
  assert.equal(tableLayout.role, 'region', 'table wrapper is exposed as a named region');
  assert.equal(tableLayout.tabIndex, 0, 'table wrapper is keyboard focusable');
  assert.equal(tableLayout.overflowX, 'auto', 'table can scroll horizontally inside its own region');
  assert.equal(tableLayout.regionFitsParent, true, 'table wrapper must stay within the page width: ' + JSON.stringify(tableLayout));
  assert.equal(tableLayout.pageFits, true, 'narrow Computers page must not overflow: ' + JSON.stringify(tableLayout));
  assert.ok(tableLayout.label, 'table wrapper has an accessible name');
  assert.ok(tableLayout.scrollWidth > tableLayout.regionWidth,
    'mobile plan table overflows only inside its own scroll region: ' + JSON.stringify(tableLayout));
  assert.equal(await evalJs('(() => { const region = document.querySelector("[data-testid=\\\"computers-plan-table-wrap\\\"]");'
    + 'if (!region) return false; region.scrollLeft = 0; region.focus(); return document.activeElement === region; })()'),
    true, 'the narrow plan table scroll region receives real keyboard focus');
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35,
  });
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'End', code: 'End', windowsVirtualKeyCode: 35,
  });
  await waitFor('document.querySelector("[data-testid=\\\"computers-plan-table-wrap\\\"]")?.scrollLeft > 0',
    3_000, 'keyboard End scrolls the focused table region horizontally');
  const keyboardScrollLeft = await evalJs('document.querySelector("[data-testid=\\\"computers-plan-table-wrap\\\"]")?.scrollLeft ?? 0');
  assert.ok(keyboardScrollLeft > 0, 'keyboard navigation actually changes the region scroll position');
  const planActionSpacing = await evalJs('(() => {'
    + 'const region = document.querySelector("[data-testid=\\\"computers-plan-table-wrap\\\"]");'
    + 'const action = document.querySelector("[data-testid=\\\"computers-plan-create\\\"]");'
    + 'if (!region || !action) return null;'
    + 'const regionRect = region.getBoundingClientRect();'
    + 'const actionRect = action.getBoundingClientRect();'
    + 'return { regionBottom: regionRect.bottom, actionTop: actionRect.top,'
    + 'gap: actionRect.top - regionRect.bottom, display: getComputedStyle(action).display };'
    + '})()');
  assert.ok(planActionSpacing && planActionSpacing.gap >= 8,
    'the create action must sit below the table and its horizontal scrollbar: ' + JSON.stringify(planActionSpacing));
  assert.equal(planActionSpacing.display, 'block', 'the action begins on its own line below the scroll region');
  await evalJs('document.querySelector("[data-testid=\\\"computers-plan-table-wrap\\\"]").scrollIntoView({ block: "center" })');
  await evalJs('(() => { const region = document.querySelector("[data-testid=\\\"computers-plan-table-wrap\\\"]"); if (!region) return false; region.scrollLeft = 0; return true; })()');
  await waitFor('document.querySelector("[data-testid=\\\"computers-plan-table-wrap\\\"]")?.scrollLeft === 0',
    3_000, 'restore the first plan-table column before the phone screenshot');
  const captureScrollLeft = await evalJs('document.querySelector("[data-testid=\\\"computers-plan-table-wrap\\\"]")?.scrollLeft ?? -1');
  assert.equal(captureScrollLeft, 0, 'the phone screenshot shows the complete plan table from its first column');
  await captureVisualEvidence('computer-host-summary-mobile-plan-table-390.png');
});
