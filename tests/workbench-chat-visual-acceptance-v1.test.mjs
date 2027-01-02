/**
 * Full-screen Chat workbench acceptance in the real packaged Electron renderer.
 *
 * This is intentionally not a source-contract test: it launches the app in an
 * isolated profile, exercises navigation + inspector + mobile drawer state,
 * checks the visible composer and critical accessible names, and captures the
 * actual primary workspace at desktop and phone dimensions.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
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
const PROFILE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workbench-chat-'));
const USER_DATA_DIR = path.join(PROFILE_ROOT, 'profile');
const XDG_DIR = path.join(PROFILE_ROOT, 'xdg');
const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

fs.mkdirSync(USER_DATA_DIR, { recursive: true });
fs.mkdirSync(XDG_DIR, { recursive: true });

let child = null;
let ws = null;
let cdp = null;
const pageExceptions = [];

async function evalJs(expression) {
  assert.ok(cdp, 'CDP must be connected before evaluating renderer state');
  return cdp.evalJsStrict(expression, 15_000);
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await cdp.evalJs(expression);
      if (!isEvalBusy(last) && last) return last;
    } catch {
      // The Electron renderer may be routing or resolving the initial host probe.
    }
    await sleep(250);
  }
  throw new Error('Timed out waiting for ' + label + '; last value: ' + String(last));
}

async function attachCdp() {
  const portDeadline = Date.now() + CDP_DEADLINE_MS;
  let port = null;
  while (Date.now() < portDeadline) {
    port = readDevToolsPort(USER_DATA_DIR);
    if (port !== null) break;
    await sleep(250);
  }
  assert.ok(port, 'DevToolsActivePort did not appear within ' + CDP_DEADLINE_MS / 1000 + 's');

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
      // Chromium can publish the port before the Electron page target is ready.
    }
    await sleep(250);
  }
  assert.ok(pageUrl, 'Electron renderer page target did not appear');

  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('Workbench CDP websocket failed')), { once: true });
  });
  cdp = createCdpHarness((message) => ws.send(message), { evaluateTimeoutMs: 15_000 });
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(JSON.stringify(message.params?.exceptionDetails ?? message).slice(0, 1500));
      return;
    }
    cdp.handleMessage(message);
  });
  await cdp.cdpCall('Runtime.enable');
  await cdp.waitFor('document.getElementById("root")?.children.length > 0', 30_000, 'React root to mount');
}

async function launchApp() {
  assert.ok(fs.existsSync(ELECTRON), 'Electron binary is missing: ' + ELECTRON);
  child = spawn(ELECTRON, ['.', '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + USER_DATA_DIR], {
    cwd: APP_DIR,
    env: {
      ...process.env,
      XDG_CONFIG_HOME: XDG_DIR,
      ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => {});
  await attachCdp();
}

async function clickTestId(testId) {
  const selector = JSON.stringify('[data-testid="' + testId + '"]');
  return evalJs('(() => { const element = document.querySelector(' + selector
    + '); if (!element || element.disabled) return false; element.focus(); element.click(); return true; })()');
}

async function pressKey(key, virtualKeyCode, textValue) {
  const event = {
    key,
    code: key,
    windowsVirtualKeyCode: virtualKeyCode,
    nativeVirtualKeyCode: virtualKeyCode,
  };
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    ...event,
    type: 'keyDown',
    ...(textValue ? { text: textValue, unmodifiedText: textValue } : {}),
  });
  await cdp.cdpCall('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
}

async function pressActivationKey(key, code, virtualKeyCode) {
  const event = { key, code, windowsVirtualKeyCode: virtualKeyCode, nativeVirtualKeyCode: virtualKeyCode };
  await cdp.cdpCall('Input.dispatchKeyEvent', { ...event, type: 'keyDown' });
  await cdp.cdpCall('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
}

async function capture(name) {
  if (process.env.UI_VISUAL_EVIDENCE !== '1') return;
  await cdp.cdpCall('Page.enable');
  const screenshot = await cdp.cdpCall('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  assert.ok(screenshot?.data, 'Chromium returned screenshot bytes for ' + name);
  const output = path.join(REPO, 'artifacts', 'ui-acceptance', 'workbench-chat');
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, name), Buffer.from(screenshot.data, 'base64'));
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
  const stopped = await Promise.race([exited.then(() => true), sleep(5_000).then(() => false)]);
  if (!stopped && proc.exitCode === null && proc.signalCode === null) {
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
  fs.rmSync(PROFILE_ROOT, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, 'Chat workbench renderer exceptions: ' + pageExceptions.slice(0, 5).join('\n'));
});

test('real Electron Chat workbench is operable, accessible and composed at desktop + phone sizes', { skip: !hasDisplay }, async () => {
  await waitFor('!!document.querySelector(".onboarding")', 30_000, 'first-run onboarding');
  assert.equal(
    await evalJs('(() => { const button = document.querySelector(".onboarding .row button.btn"); if (!button || button.disabled) return false; button.click(); return true; })()'),
    true,
    'create a sample agent inside the isolated test profile',
  );
  await waitFor('!document.querySelector(".onboarding") && !!document.querySelector("[data-testid=\\\"chat-workbench\\\"] .chat-input textarea")',
    30_000, 'Chat composer after sample agent creation');
  await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await sleep(500);

  let paletteAxNodes = [];
  const initial = await evalJs('(() => {'
    + 'const shell = document.querySelector(".workspace-sidebar");'
    + 'const chat = document.querySelector("[data-testid=\\\"chat-workbench\\\"]");'
    + 'const toggle = document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]");'
    + 'const context = document.querySelector("[data-testid=\\\"chat-context-toggle\\\"]");'
    + 'const composer = chat?.querySelector(".chat-input textarea");'
    + 'const tools = document.querySelector("[data-testid=\\\"workspace-tools-toggle\\\"]");'
    + 'const agents = [...document.querySelectorAll("button.workspace-agent-select")];'
    + 'return { shell: !!shell, chatTag: chat?.tagName ?? "", composer: !!composer,'
    + 'composerName: composer?.getAttribute("aria-label") ?? "",'
    + 'collapseName: toggle?.getAttribute("aria-label") ?? "",'
    + 'collapseControls: toggle?.getAttribute("aria-controls") ?? "",'
    + 'toolsName: tools?.getAttribute("aria-label") ?? "",'
    + 'contextName: context?.getAttribute("aria-label") || context?.getAttribute("title") || "",'
    + 'moreActionsName: document.querySelector("[data-testid=\\\"chat-session-more-toggle\\\"]")?.getAttribute("aria-label") ?? "",'
    + 'sessionToolbar: !!document.querySelector("[data-testid=\\\"chat-session-toolbar\\\"]"),'
    + 'chatLogRole: chat?.querySelector(".chat-message-log")?.getAttribute("role") ?? "",'
    + 'agentCount: agents.length, agentNames: agents.map((a) => a.getAttribute("aria-label") || ""),'
    + 'starterPromptCount: document.querySelectorAll("[data-testid^=\\\"chat-starter-prompt-\\\"]").length,'
    + 'hasOldMenu: !!document.querySelector(".sidebar-nav-menu, .sidebar-nav-dropdown"),'
    + 'hasStarterCards: !!document.querySelector(".starter-grid, .starter-card") };'
    + '})()');
  assert.ok(initial.shell, 'persistent workspace sidebar is present');
  assert.equal(initial.chatTag, 'MAIN', 'primary Chat route is a semantic main landmark');
  assert.ok(initial.composer, 'primary chat composer is mounted');
  assert.ok(initial.composerName.trim(), 'composer has an explicit accessible name');
  assert.ok(initial.collapseName.trim(), 'sidebar collapse control has an accessible name');
  const collapseContrast = await evalJs('(() => {'
    + 'const element = document.querySelector("[data-testid=sidebar-collapse-toggle]");'
    + 'if (!element) return 0;'
    + 'const parse = (color) => { const values = color.match(/[0-9.]+/g); return values?.length >= 3 ? values.slice(0, 3).map(Number) : null; };'
    + 'const luminance = (color) => { const channels = parse(color); if (!channels) return 0;'
    + 'const linear = channels.map((value) => { const channel = value / 255; return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4); });'
    + 'return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722; };'
    + 'const style = getComputedStyle(element); const foreground = luminance(style.color); const background = luminance(style.backgroundColor);'
    + 'return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);'
    + '})()');
  assert.ok(collapseContrast >= 4.5, 'sidebar collapse chevron meets 4.5:1 contrast against its button surface: ' + collapseContrast.toFixed(2));
  assert.equal(initial.collapseControls, 'workspace-sidebar-scroll', 'collapse control references the real navigation region');
  assert.ok(initial.toolsName.trim(), 'native Tools & Destinations disclosure has an accessible name');
  assert.ok(initial.contextName.trim(), 'session inspector toggle has an explicit accessible name');
  assert.ok(initial.moreActionsName.trim(), 'secondary session actions disclosure has an accessible name');
  assert.equal(initial.sessionToolbar, true, 'session actions use a dedicated compact toolbar');
  assert.ok(initial.agentCount > 0, 'the workbench renders the sample agent');
  assert.ok(initial.agentNames.every((name) => name.trim()), 'every agent selection control has a useful accessible name');
  assert.equal(initial.starterPromptCount, 3, 'empty Chat exposes three curated, actionable starter prompts');
  assert.equal(initial.chatLogRole, 'log', 'conversation history is exposed as a live log');
  await capture('workbench-chat-empty-starter-prompts-1440x900.png');
  assert.equal(await clickTestId('chat-starter-prompt-review'), true, 'starter prompt is an actual composer action');
  await waitFor('document.querySelector(".chat-input textarea")?.value.includes("workspace")', 5_000,
    'starter prompt text inserted into the composer');
  await waitFor('document.activeElement === document.querySelector(".chat-input textarea")',
    3_000, 'starter prompt returns focus to the composer');
  assert.equal(await evalJs('document.querySelectorAll(".msg").length'), 0,
    'starter prompt insertion never sends a message automatically');
  await evalJs('(() => { const input = document.querySelector(".chat-input textarea"); if (!input) return false;'
    + 'const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;'
    + 'setter.call(input, ""); input.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
  assert.equal(initial.hasOldMenu, false, 'rejected icon-only navigation is absent');
  assert.equal(initial.hasStarterCards, false, 'rejected starter-card grid is absent');

  // Inspect Chromium's computed accessibility tree for the actual mounted UI,
  // not just JSX attributes. Keep the compact snapshot as a review artifact.
  const chatAx = await cdp.cdpCall('Accessibility.getFullAXTree');
  assert.ok(Array.isArray(chatAx?.nodes) && chatAx.nodes.length > 0, 'Chromium exposes a non-empty accessibility tree');
  const normalizeAx = (nodes) => nodes.filter((node) => !node.ignored).map((node) => ({
    role: node.role?.value ?? '',
    name: node.name?.value ?? '',
    description: node.description?.value ?? '',
    value: node.value?.value ?? '',
  }));
  const chatAxNodes = normalizeAx(chatAx.nodes);
  const hasAx = (role, name = '') => chatAxNodes.some((node) =>
    node.role === role && (!name || node.name.includes(name)),
  );
  assert.ok(hasAx('main'), 'Chromium AX tree includes the primary main landmark');
  assert.ok(hasAx('log'), 'Chromium AX tree exposes the conversation log role');
  assert.ok(hasAx('textbox', initial.composerName), 'Chromium AX names the composer textbox');
  assert.ok(hasAx('button', initial.collapseName), 'Chromium AX names the sidebar collapse control');
  assert.ok(
    hasAx('DisclosureTriangle', initial.toolsName),
    'Chromium AX exposes the native Tools & Destinations summary as a named disclosure triangle',
  );
  assert.ok(hasAx('button', initial.contextName), 'Chromium AX names the session inspector control');
  assert.ok(hasAx('button', initial.moreActionsName), 'Chromium AX exposes the secondary session tools toggle as a named button');
  for (const name of initial.agentNames) {
    assert.ok(hasAx('button', name), 'Chromium AX exposes the named agent selector: ' + name);
  }

  await evalJs('document.querySelector(".chat-input textarea")?.focus()');
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2,
  });
  await cdp.cdpCall('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2,
  });
  await waitFor('!!document.querySelector("[data-testid=\\\"command-palette\\\"]")', 5_000,
    'command palette opens from Ctrl+K');
  const paletteSemantics = await evalJs('(() => {'
    + 'const dialog = document.querySelector("[data-testid=\\\"command-palette\\\"]");'
    + 'const input = document.querySelector("[data-testid=\\\"command-palette-input\\\"]");'
    + 'const list = document.getElementById("command-palette-options");'
    + 'const active = input?.getAttribute("aria-activedescendant");'
    + 'return { dialogRole: dialog?.getAttribute("role") ?? "", modal: dialog?.getAttribute("aria-modal") ?? "",'
    + 'labelledBy: dialog?.getAttribute("aria-labelledby") ?? "", inputRole: input?.getAttribute("role") ?? "",'
    + 'controls: input?.getAttribute("aria-controls") ?? "", active, activeRole: active ? document.getElementById(active)?.getAttribute("role") ?? "" : "",'
    + 'listRole: list?.getAttribute("role") ?? "" };'
    + '})()');
  assert.equal(paletteSemantics.dialogRole, 'dialog', 'palette is a semantic dialog');
  assert.equal(paletteSemantics.modal, 'true', 'palette is announced as modal');
  assert.equal(paletteSemantics.labelledBy, 'command-palette-title', 'palette has a programmatic title');
  assert.equal(paletteSemantics.inputRole, 'combobox', 'palette query uses combobox semantics');
  assert.equal(paletteSemantics.controls, 'command-palette-options', 'combobox identifies the result listbox');
  assert.ok(paletteSemantics.active, 'combobox identifies the active result');
  assert.equal(paletteSemantics.activeRole, 'option', 'active palette item is an option');
  assert.equal(paletteSemantics.listRole, 'listbox', 'palette results expose a listbox');
  const paletteVisual = await evalJs('(() => {'
    + 'const rows = [...document.querySelectorAll(".command-palette .palette-item")];'
    + 'return { count: rows.length, withIcon: rows.filter((row) => !!row.querySelector(".palette-item-main > svg.icon")).length };'
    + '})()');
  assert.ok(paletteVisual.count > 0, 'command palette renders available commands');
  assert.equal(paletteVisual.withIcon, paletteVisual.count, 'every command palette result uses the shared SVG icon system');
  const paletteAx = await cdp.cdpCall('Accessibility.getFullAXTree');
  paletteAxNodes = normalizeAx(paletteAx.nodes);
  assert.ok(paletteAxNodes.some((node) => node.role === 'dialog' && node.name.length > 0),
    'Chromium AX tree exposes a named command dialog');
  assert.ok(paletteAxNodes.some((node) => node.role === 'combobox' && node.name.length > 0),
    'Chromium AX tree exposes the named command combobox');
  assert.ok(paletteAxNodes.some((node) => node.role === 'listbox'),
    'Chromium AX tree exposes the command results listbox');
  await capture('workbench-command-palette-desktop-1440x900.png');
  await pressKey('ArrowDown', 40);
  await waitFor('document.querySelector("[data-testid=\\\"command-palette-input\\\"]")?.getAttribute("aria-activedescendant") !== '
    + JSON.stringify(paletteSemantics.active), 3_000, 'active option follows keyboard navigation');
  await pressKey('Escape', 27);
  await waitFor('!document.querySelector("[data-testid=\\\"command-palette\\\"]")', 5_000,
    'Escape closes the command palette');
  assert.equal(await evalJs('document.activeElement === document.querySelector(".chat-input textarea")'), true,
    'closing command palette restores focus to the prior composer control');

  // Exercise actual conversation lifecycle in the isolated Electron profile:
  // create -> rename -> search/select -> delete with an accessible alert dialog.
  assert.ok(await evalJs('document.querySelector("[data-testid=\\\"thread-new\\\"]")?.getAttribute("aria-label")?.trim().length > 0'),
    'new conversation action has an accessible name');
  const threadBaseline = await evalJs('(async () => {'
    + 'const activeBot = document.querySelector(".workspace-agent-row.active");'
    + 'const botId = activeBot?.getAttribute("data-bot-id");'
    + 'if (!botId) return null;'
    + 'const threads = await window.openBot.listThreads(botId);'
    + 'return { botId, count: threads.length, ids: threads.map((thread) => thread.id) };'
    + '})()');
  assert.ok(threadBaseline?.botId, 'read the active agent identity before changing its conversations');
  const activeBotId = threadBaseline.botId;
  const initialThreadIds = threadBaseline.ids;
  assert.ok(initialThreadIds.length > 0, 'listThreads guarantees a persisted default conversation');
  await waitFor(
    'document.querySelectorAll(".workspace-conversation-wrap").length === ' + initialThreadIds.length,
    10_000,
    'Sidebar hydrates the exact persisted conversation baseline before lifecycle actions',
  );

  // Seed a real persisted user turn before capturing the Chat workspace.
  // The isolated sample agent has no provider credential; chat:send saves
  // the user message into BotMemory before the provider run settles. This
  // mirrors the existing threads-ui5 smoke rather than inserting mock DOM.
  const seededChatText = 'Workbench visual acceptance: inspect a local task and report its status.';
  const defaultThreadId = initialThreadIds[0];
  const seededChat = await evalJs('(async () => {'
    + 'const send = window.openBot?.sendChat;'
    + 'if (typeof send !== "function") return false;'
    + 'void send(' + JSON.stringify(activeBotId) + ', ' + JSON.stringify(seededChatText)
    + ', ' + JSON.stringify(defaultThreadId) + ').catch(() => undefined);'
    + 'return true;'
    + '})()');
  assert.equal(seededChat, true, 'seed a persisted user message through the real chat IPC');
  await sleep(3_000);
  await cdp.cdpCall('Page.enable');
  await cdp.cdpCall('Page.reload', { ignoreCache: true });
  await cdp.waitFor('document.getElementById("root")?.children.length > 0',
    30_000, 'React root to remount after loading the persisted Chat message');
  const defaultThreadSelector = '.workspace-conversation-wrap[data-thread-id=' + JSON.stringify(defaultThreadId) + ']';
  await waitFor('!!document.querySelector("[data-testid=\\\"chat-workbench\\\"] .chat-input textarea")'
    + ' && !!document.querySelector(' + JSON.stringify(defaultThreadSelector) + ')',
    30_000, 'Chat composer and exact default conversation row after reload');
  assert.equal(await evalJs('(() => { const row = document.querySelector(' + JSON.stringify(defaultThreadSelector)
    + '); if (!row) return false; row.click(); return true; })()'),
    true, 'select the exact conversation containing the persisted acceptance message');
  await waitFor('[...document.querySelectorAll(".msg.user")].some((node) => node.textContent.includes('
    + JSON.stringify(seededChatText) + '))',
    30_000, 'persisted user message to render in the real Chat transcript');
  const populatedChatAx = await cdp.cdpCall('Accessibility.getFullAXTree');
  const populatedChatAxNodes = normalizeAx(populatedChatAx.nodes);
  assert.ok(populatedChatAxNodes.length > 0, 'populated Chat has a computed Chromium accessibility tree');
  const populatedChat = await evalJs('(() => ({'
    + 'userMessageVisible: [...document.querySelectorAll(".msg.user")].some((node) => node.textContent.includes('
    + JSON.stringify(seededChatText) + ')),'
    + 'emptyStateVisible: !!document.querySelector("[data-testid=\\\"chat-empty\\\"]"),'
    + 'messageCount: document.querySelectorAll(".msg").length'
    + '}))()');
  assert.equal(populatedChat.userMessageVisible, true, 'Chat screenshot must show the persisted acceptance message');
  assert.equal(populatedChat.emptyStateVisible, false, 'Chat screenshot must not be an empty-state capture');
  const desktopMessageLayout = await evalJs('(() => {'
    + 'const message = [...document.querySelectorAll(".msg.user")].find((node) => node.textContent.includes('
    + JSON.stringify(seededChatText) + '));'
    + 'const style = message ? getComputedStyle(message) : null;'
    + 'const status = document.querySelector("[data-testid=\\\"stream-status\\\"]");'
    + 'const statusStyle = status ? getComputedStyle(status) : null;'
    + 'return { padding: style?.padding ?? "", radius: style?.borderRadius ?? "",'
    + 'statusPosition: statusStyle?.position ?? "", statusWidth: statusStyle?.width ?? "",'
    + 'statusHeight: statusStyle?.height ?? "" };'
    + '})()');
  assert.equal(desktopMessageLayout.padding, '11px 15px', 'desktop user message retains its intended bubble padding');
  assert.equal(desktopMessageLayout.radius, '13px', 'desktop user message retains its rounded bubble shape');
  assert.equal(desktopMessageLayout.statusPosition, 'absolute', 'idle status live region stays mounted out of normal flow');
  assert.equal(desktopMessageLayout.statusWidth, '1px', 'empty status region is visually clipped without display:none');
  assert.equal(desktopMessageLayout.statusHeight, '1px', 'empty status region adds no idle row height');

  // Exercise the real per-turn button and the persistent live region through
  // Chromium, replacing only the OS clipboard boundary with a deterministic spy.
  const copySetup = await evalJs('(() => {'
    + 'window.__chatCopyWrites = [];'
    + 'Object.defineProperty(navigator, "clipboard", { configurable: true, value: {'
    + 'writeText: async (value) => { window.__chatCopyWrites.push(value); }'
    + '} });'
    + 'const region = document.querySelector("[data-testid=\\\"user-turn-copy-announcement\\\"]");'
    + 'const message = [...document.querySelectorAll(".msg.user")].find((node) => node.textContent.includes('
    + JSON.stringify(seededChatText) + '));'
    + 'const button = message?.querySelector("[data-testid^=\\\"copy-user-turn-\\\"]");'
    + 'return { region: !!region, role: region?.getAttribute("role") ?? "", live: region?.getAttribute("aria-live") ?? "",'
    + 'atomic: region?.getAttribute("aria-atomic") ?? "", button: !!button, name: button?.getAttribute("aria-label") ?? "" };'
    + '})()');
  assert.equal(copySetup.region, true, 'persistent copy announcement is mounted before interaction');
  assert.equal(copySetup.role, 'status');
  assert.equal(copySetup.live, 'polite');
  assert.equal(copySetup.atomic, 'true');
  assert.ok(copySetup.button && copySetup.name.trim(), 'the persisted user turn exposes a named copy button');
  assert.equal(await evalJs('(() => { const message = [...document.querySelectorAll(".msg.user")].find((node) => node.textContent.includes('
    + JSON.stringify(seededChatText) + ')); const button = message?.querySelector("[data-testid^=\\\"copy-user-turn-\\\"]"); if (!button) return false; button.click(); return true; })()'),
    true, 'activate copy on the actual persisted user message');
  await waitFor('document.querySelector("[data-testid=\\\"user-turn-copy-announcement\\\"]")?.textContent.trim() === '
    + JSON.stringify('Đã sao chép.'), 5_000, 'successful copy feedback reaches the live region');
  assert.deepEqual(await evalJs('window.__chatCopyWrites'), [seededChatText],
    'the clipboard receives the exact user-turn text');
  const copyAx = await cdp.cdpCall('Accessibility.getFullAXTree');
  const copyAxNodes = normalizeAx(copyAx.nodes);
  assert.ok(copyAxNodes.some((node) => node.role === 'status'),
    'Chromium accessibility tree exposes the successful copy announcement');

  await evalJs('Object.defineProperty(navigator, "clipboard", { configurable: true, value: {'
    + 'writeText: async () => { throw new Error("clipboard denied"); } } });');
  assert.equal(await evalJs('(() => { const message = [...document.querySelectorAll(".msg.user")].find((node) => node.textContent.includes('
    + JSON.stringify(seededChatText) + ')); const button = message?.querySelector("[data-testid^=\\\"copy-user-turn-\\\"]"); if (!button) return false; button.click(); return true; })()'),
    true, 'exercise clipboard rejection on the same real button');
  await waitFor('document.querySelector("[data-testid=\\\"user-turn-copy-announcement\\\"]")?.textContent.trim() === '
    + JSON.stringify('Không sao chép được.'), 5_000, 'clipboard failure is announced without claiming success');
  await evalJs('Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => undefined } });');
  assert.equal(await evalJs('(() => { const message = [...document.querySelectorAll(".msg.user")].find((node) => node.textContent.includes('
    + JSON.stringify(seededChatText) + ')); const button = message?.querySelector("[data-testid^=\\\"copy-user-turn-\\\"]"); if (!button) return false; button.click(); return true; })()'),
    true, 'restore a successful clipboard result before screenshot capture');
  await waitFor('document.querySelector("[data-testid=\\\"user-turn-copy-announcement\\\"]")?.textContent.trim() === '
    + JSON.stringify('Đã sao chép.'), 5_000, 'success announcement returns after a prior failure');
  await capture('workbench-chat-user-turn-copy-desktop-1440x900.png');

  const focusedNewThread = await evalJs('(() => { const button = document.querySelector("[data-testid=\\\"thread-new\\\"]"); if (!button || button.disabled) return false; button.focus(); return document.activeElement === button; })()');
  assert.equal(focusedNewThread, true, 'new conversation action is keyboard focusable');
  assert.equal(await clickTestId('thread-new'), true, 'create a conversation through the actual accessible control');
  await waitFor(
    'window.openBot.listThreads(' + JSON.stringify(activeBotId) + ').then((threads) => threads.length === ' + (initialThreadIds.length + 1) + ')',
    10_000,
    'new conversation is persisted through IPC',
  );
  const threadsAfterCreate = await evalJs('window.openBot.listThreads(' + JSON.stringify(activeBotId) + ')');
  const createdThreadIds = threadsAfterCreate.map((thread) => thread.id).filter((id) => !initialThreadIds.includes(id));
  assert.equal(createdThreadIds.length, 1, 'create action adds exactly one new persistent conversation');
  const createdThreadId = createdThreadIds[0];
  const createdRowSelector = '.workspace-conversation-wrap[data-thread-id=' + JSON.stringify(createdThreadId) + ']';
  await waitFor('!!document.querySelector(' + JSON.stringify(createdRowSelector) + ')',
    10_000, 'new conversation row with the exact persisted identity');

  assert.equal(await evalJs('(() => { const row = document.querySelector(' + JSON.stringify(createdRowSelector)
    + '); if (!row) return false; row.click(); return true; })()'), true,
    'select a clean thread for the scroll-follow interaction test');
  await waitFor('!!document.querySelector(' + JSON.stringify(createdRowSelector + '.active') + ')',
    5_000, 'new thread selected before scroll-follow test turns');
  const scrollSeedText = 'Scroll-follow acceptance keeps the reader position stable while new activity arrives. ';
  for (let index = 0; index < 8; index += 1) {
    const text = scrollSeedText.repeat(3) + 'Turn ' + (index + 1) + '.';
    assert.equal(await evalJs('(() => { const input = document.querySelector(".chat-input textarea");'
      + 'if (!input || input.disabled) return false;'
      + 'const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;'
      + 'setter.call(input, ' + JSON.stringify(text) + ');'
      + 'input.dispatchEvent(new Event("input", { bubbles: true })); input.focus(); return true; })()'),
      true, 'enter a real scroll-follow interaction turn ' + (index + 1));
    await pressKey('Enter', 13, '\r');
    await waitFor('document.querySelectorAll(".msg.user").length >= ' + (index + 1)
      + ' && !document.querySelector(".chat-input textarea")?.disabled',
      25_000, 'scroll-follow turn ' + (index + 1) + ' to settle in the isolated local profile');
  }
  assert.equal(await evalJs('(() => { const body = document.querySelector(".chat-body");'
    + 'return !!body && body.scrollHeight > body.clientHeight + 40; })()'), true,
    'a long local conversation creates a scrollable history region');
  await evalJs('(() => { const body = document.querySelector(".chat-body"); if (!body) return false;'
    + 'body.scrollTop = 0; body.dispatchEvent(new Event("scroll", { bubbles: true })); return true; })()');
  await waitFor('!!document.querySelector("[data-testid=\\\"chat-jump-to-latest\\\"]")',
    3_000, 'Jump to latest appears when reader leaves the bottom');
  assert.equal(await evalJs('document.querySelector(".chat-body")?.scrollTop <= 1'), true,
    'reader is inspecting the oldest part of the conversation');
  const lastText = scrollSeedText.repeat(3) + 'New arrival while reading older turns.';
  assert.equal(await evalJs('(() => { const input = document.querySelector(".chat-input textarea");'
    + 'if (!input || input.disabled) return false;'
    + 'const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;'
    + 'setter.call(input, ' + JSON.stringify(lastText) + ');'
    + 'input.dispatchEvent(new Event("input", { bubbles: true })); input.focus(); return true; })()'),
    true, 'prepare a new arrival while the reader is away from the bottom');
  await waitFor('document.querySelector(".chat-input textarea")?.value === ' + JSON.stringify(lastText),
    5_000, 'new arrival text is present in the focused composer');
  await waitFor('document.activeElement === document.querySelector(".chat-input textarea")',
    5_000, 'composer is focused before sending the new arrival');
  await pressKey('Enter', 13, '\r');
  await waitFor('document.querySelectorAll(".msg.user").length >= 9 && !document.querySelector(".chat-input textarea")?.disabled',
    25_000, 'new message arrives while reader is browsing older history');
  const readerPosition = await evalJs('(() => { const body = document.querySelector(".chat-body");'
    + 'return { scrollTop: body?.scrollTop ?? -1, jumpVisible: !!document.querySelector("[data-testid=\\\"chat-jump-to-latest\\\"]") }; })()');
  assert.ok(readerPosition.scrollTop <= 1, 'new message must not yank reader to latest: ' + JSON.stringify(readerPosition));
  assert.equal(readerPosition.jumpVisible, true, 'Jump to latest remains when new messages arrive off-bottom');
  assert.equal(await clickTestId('chat-jump-to-latest'), true, 'jump back to latest conversation turn');
  await waitFor('document.querySelector(".chat-body")?.scrollHeight - document.querySelector(".chat-body")?.scrollTop - document.querySelector(".chat-body")?.clientHeight <= 2'
    + ' && !document.querySelector("[data-testid=\\\"chat-jump-to-latest\\\"]")',
    3_000, 'Jump to latest restores automatic following');
  assert.equal(await evalJs('(() => { const row = document.querySelector(' + JSON.stringify(createdRowSelector) + ');'
    + 'const rename = row?.querySelector(".workspace-conversation-actions button[aria-label]");'
    + 'if (!rename) return false; rename.click(); return true; })()'),
  true, 'open the conversation rename action');
  await waitFor('!!document.querySelector("[data-testid=\\\"thread-rename-input\\\"]")',
    5_000, 'conversation rename input');
  const renameInput = await evalJs('(() => {'
    + 'const input = document.querySelector("[data-testid=\\\"thread-rename-input\\\"]");'
    + 'if (!input) return false;'
    + 'const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;'
    + 'if (!setter) return false; setter.call(input, "Workbench Acceptance Thread");'
    + 'input.dispatchEvent(new Event("input", { bubbles: true }));'
    + 'input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));'
    + 'return true; })()');
  assert.equal(renameInput, true, 'rename conversation through the visible control');
  await waitFor('document.querySelector(' + JSON.stringify(createdRowSelector + ' .workspace-conversation-title') + ')?.textContent.includes("Workbench Acceptance Thread")',
    10_000, 'renamed conversation with the exact persisted identity');
  const threadSearchResult = await evalJs('(() => {'
    + 'const input = document.querySelector("[data-testid=\\\"thread-search\\\"]");'
    + 'if (!input) return false;'
    + 'const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;'
    + 'if (!setter) return false; setter.call(input, "Workbench Acceptance Thread");'
    + 'input.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
  assert.equal(threadSearchResult, true, 'enter a conversation title into thread search');
  const searchResultSelector = '.workspace-conversation-row[data-thread-id=' + JSON.stringify(createdThreadId) + ']';
  await waitFor('!!document.querySelector(' + JSON.stringify(searchResultSelector) + ')',
    10_000, 'search result for the exact created conversation');
  assert.equal(await evalJs('(() => { const row = document.querySelector(' + JSON.stringify(searchResultSelector) + '); if (!row) return false; row.click(); return true; })()'),
    true, 'select the exact matching conversation search result');
  await waitFor('document.querySelector("[data-testid=\\\"thread-search\\\"]")?.value === ""'
    + ' && !!document.querySelector(' + JSON.stringify(createdRowSelector + '.active') + ')',
    5_000, 'conversation search resets and the intended conversation is active');
  assert.equal(await evalJs('(() => { const row = document.querySelector(' + JSON.stringify(createdRowSelector) + ');'
    + 'const actions = row?.querySelectorAll(".workspace-conversation-actions button");'
    + 'if (!actions || actions.length < 2) return false; actions[1].click(); return true; })()'),
    true, 'open the delete confirmation for the exact selected conversation');
  await waitFor('!!document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"]")',
    5_000, 'accessible conversation deletion alert dialog');
  const dialogAx = await cdp.cdpCall('Accessibility.getFullAXTree');
  const dialogAxNodes = normalizeAx(dialogAx.nodes);
  assert.ok(dialogAxNodes.some((node) => node.role === 'alertdialog'),
    'Chromium AX tree exposes the deletion confirmation as an alert dialog');
  const dialogSemantics = await evalJs('(() => {'
    + 'const dialog = document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"]");'
    + 'const title = dialog?.getAttribute("aria-labelledby");'
    + 'const description = dialog?.getAttribute("aria-describedby");'
    + 'return { role: dialog?.getAttribute("role") ?? "", modal: dialog?.getAttribute("aria-modal") ?? "",'
    + 'title: title ? document.getElementById(title)?.textContent.trim() : "",'
    + 'description: description ? document.getElementById(description)?.textContent.trim() : "",'
    + 'cancelFocused: document.activeElement?.textContent.trim() === dialog?.querySelector(".btn.secondary")?.textContent.trim() };'
    + '})()');
  assert.equal(dialogSemantics.role, 'alertdialog', 'delete confirmation uses alertdialog semantics');
  assert.equal(dialogSemantics.modal, 'true', 'delete confirmation is announced as modal');
  assert.ok(dialogSemantics.title.length > 0, 'delete confirmation has a programmatic title');
  assert.ok(dialogSemantics.description.length > 0, 'delete confirmation has programmatic explanatory text');
  assert.equal(dialogSemantics.cancelFocused, true, 'safe cancel action receives initial focus');
  await cdp.cdpCall('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await cdp.cdpCall('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.equal(await evalJs('document.activeElement === document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"] .btn.danger")'),
    true, 'Tab moves to the destructive action inside the alert dialog');
  await cdp.cdpCall('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await cdp.cdpCall('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.equal(await evalJs('document.activeElement === document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"] .btn.secondary")'),
    true, 'Tab at the final dialog control wraps to Cancel');
  await cdp.cdpCall('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
  await cdp.cdpCall('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
  assert.equal(await evalJs('document.activeElement === document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"] .btn.danger")'),
    true, 'Shift+Tab at the first dialog control wraps to the final control');
  await cdp.cdpCall('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await cdp.cdpCall('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await waitFor('!document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"]")',
    5_000, 'Escape dismisses the deletion alert dialog');
  const expectedBeforeDeleteIds = [...initialThreadIds, createdThreadId].sort();
  const domIdsBeforeDelete = await evalJs('[...document.querySelectorAll(".workspace-conversation-wrap")].map((row) => row.getAttribute("data-thread-id")).sort()');
  assert.deepEqual(domIdsBeforeDelete, expectedBeforeDeleteIds,
    'Escape cancels deletion without removing or substituting any conversation');
  assert.equal(await evalJs('document.activeElement === document.querySelector(' + JSON.stringify(createdRowSelector + ' .workspace-conversation-actions button[aria-label] + button[aria-label]') + ')'),
    true, 'closing the dialog restores focus to the exact delete trigger');
  assert.equal(await evalJs('(() => { const row = document.querySelector(' + JSON.stringify(createdRowSelector) + ');'
    + 'const actions = row?.querySelectorAll(".workspace-conversation-actions button");'
    + 'if (!actions || actions.length < 2) return false; actions[1].click(); return true; })()'),
    true, 'reopen deletion on the exact conversation after cancelling with Escape');
  await waitFor('!!document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"]")',
    5_000, 'deletion alert dialog reopens');
  assert.equal(await evalJs('(() => { const button = document.querySelector("[data-testid=\\\"thread-delete-dialog\\\"] .btn.danger"); if (!button) return false; button.click(); return true; })()'),
    true, 'confirm conversation deletion');
  const expectedAfterDeleteIds = [...initialThreadIds].sort();
  const persistedDeletePredicate = 'window.openBot.listThreads(' + JSON.stringify(activeBotId) + ').then((threads) => {'
    + 'const ids = threads.map((thread) => thread.id).sort();'
    + 'return !ids.includes(' + JSON.stringify(createdThreadId) + ')'
    + ' && JSON.stringify(ids) === ' + JSON.stringify(JSON.stringify(expectedAfterDeleteIds)) + '; })';
  try {
    await waitFor(persistedDeletePredicate, 10_000,
      'delete removes the created conversation while preserving every pre-existing conversation ID');
    await waitFor('JSON.stringify([...document.querySelectorAll(".workspace-conversation-wrap")].map((row) => row.getAttribute("data-thread-id")).sort()) === '
      + JSON.stringify(JSON.stringify(expectedAfterDeleteIds)),
      10_000, 'Sidebar renders exactly the pre-existing conversation identities after deletion');
  } catch (error) {
    const diagnostic = await evalJs('(async () => {'
      + 'const persisted = await window.openBot.listThreads(' + JSON.stringify(activeBotId) + ');'
      + 'return { domRows: [...document.querySelectorAll(".workspace-conversation-wrap")].map((row) => ({ id: row.getAttribute("data-thread-id"), title: row.querySelector(".workspace-conversation-title")?.textContent ?? "" })),'
      + 'persistedRows: persisted.map((thread) => ({ id: thread.id, title: thread.title })),'
      + 'expectedOriginalIds: ' + JSON.stringify(expectedAfterDeleteIds) + ','
      + 'createdThreadId: ' + JSON.stringify(createdThreadId) + ','
      + 'loadErrors: [...document.querySelectorAll("[role=\\\"alert\\\"]")].map((node) => node.textContent.trim()) };'
      + '})()');
    throw new Error(String(error.message) + '; delete identity diagnostic: ' + JSON.stringify(diagnostic));
  }
  assert.equal(await evalJs('document.activeElement === document.querySelector("[data-testid=\\\"thread-new\\\"]")'),
    true, 'after deleting the active thread, focus returns to the persistent new-conversation action');

  // Exercise the native task disclosure with an actual keyboard Enter press.
  const focusedToolsToggle = await evalJs('(() => { const button = document.querySelector("[data-testid=\\\"workspace-tools-toggle\\\"]"); if (!button) return false; button.focus(); return document.activeElement === button; })()');
  assert.equal(focusedToolsToggle, true, 'Tools & Destinations disclosure is keyboard focusable');
  await pressKey('Enter', 13, '\r');
  await waitFor('document.querySelector("[data-testid=\\\"workspace-tools\\\"]")?.open === true',
    5_000, 'native disclosure opens from keyboard');
  const searchResult = await evalJs('(() => {'
    + 'const input = document.querySelector("[data-testid=\\\"workspace-tool-search\\\"]");'
    + 'if (!input) return false; const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;'
    + 'if (!setter) return false; setter.call(input, "Canvas"); input.dispatchEvent(new Event("input", { bubbles: true }));'
    + 'return !!document.querySelector("[data-nav-key=\\\"canvas\\\"]");'
    + '})()');
  assert.equal(searchResult, true, 'tool destination search filters to an actionable destination');
  assert.equal(await evalJs('(() => { const b = document.querySelector("[data-nav-key=\\\"canvas\\\"]"); if (!b) return false; b.click(); return true; })()'),
    true, 'select the filtered Canvas destination');
  await waitFor('document.querySelector("[data-testid=\\\"workspace-tools\\\"]")?.open === false'
    + ' && document.querySelector("[data-testid=\\\"workspace-tool-search\\\"]")?.value === ""',
    5_000, 'destination selection closes and resets Tools & Destinations');
  await waitFor('!!document.querySelector(".main") && !document.querySelector("[data-testid=\\\"chat-workbench\\\"]")',
    10_000, 'secondary destination route');
  assert.equal(await evalJs('(() => { const b = document.querySelector("[data-workspace-nav=\\\"chat\\\"]"); if (!b) return false; b.click(); return true; })()'),
    true, 'return to the primary Chat route');
  await waitFor('!!document.querySelector("[data-testid=\\\"chat-workbench\\\"]")',
    10_000, 'primary Chat route restored');

  // Low-frequency navigation stays keyboard-operable behind an explicit
  // button disclosure instead of occupying extra rows under the phone composer.
  const moreToggleFocused = await evalJs('(() => { const button = document.querySelector("[data-testid=\\\"chat-session-more-toggle\\\"]"); if (!button) return false; button.focus(); return document.activeElement === button; })()');
  assert.equal(moreToggleFocused, true, 'secondary session actions button is keyboard focusable');
  await pressKey('Enter', 13);
  await waitFor('document.querySelector("[data-testid=\\\"chat-session-more-toggle\\\"]")?.getAttribute("aria-expanded") === "true"'
    + ' && document.querySelector(".chat-session-more__menu")?.hidden === false',
    3_000, 'secondary session actions open from Enter');
  const moreMenu = await evalJs('(() => { const menu = document.querySelector("[data-testid=\\\"chat-session-more\\\"] .chat-session-more__menu"); return { visible: !!menu && menu.getClientRects().length > 0, actions: [...(menu?.querySelectorAll("button") ?? [])].map((button) => button.textContent.trim()), disabled: [...(menu?.querySelectorAll("button") ?? [])].filter((button) => button.disabled).length }; })()');
  assert.equal(moreMenu.visible, true, 'secondary session menu becomes visible');
  assert.equal(moreMenu.actions.length, 3, 'Trace, Plan and Checkpoint actions remain available in the disclosed menu');
  await pressKey('Escape', 27);
  await waitFor('document.querySelector("[data-testid=\\\"chat-session-more-toggle\\\"]")?.getAttribute("aria-expanded") === "false"'
    + ' && document.querySelector(".chat-session-more__menu")?.hidden === true'
    + ' && document.activeElement === document.querySelector("[data-testid=\\\"chat-session-more-toggle\\\"]")',
    3_000, 'secondary session actions close and restore focus on Escape');
  await pressActivationKey(' ', 'Space', 32);
  await waitFor('document.querySelector("[data-testid=\\\"chat-session-more-toggle\\\"]")?.getAttribute("aria-expanded") === "true"',
    3_000, 'secondary session actions also open from Space');
  await pressKey('Escape', 27);
  await waitFor('document.querySelector("[data-testid=\\\"chat-session-more-toggle\\\"]")?.getAttribute("aria-expanded") === "false"',
    3_000, 'Space-opened session actions close on Escape');

  // Verify the inspector's expanded state tracks its controlled panel.
  const inspectorBefore = await evalJs('document.querySelector("[data-testid=\\\"chat-context-toggle\\\"]")?.getAttribute("aria-expanded")');
  if (inspectorBefore !== 'true') {
    assert.equal(await clickTestId('chat-context-toggle'), true, 'open the session inspector');
  }
  await waitFor('document.querySelector("[data-testid=\\\"chat-context-toggle\\\"]")?.getAttribute("aria-expanded") === "true"'
    + ' && document.querySelector("[data-testid=\\\"chat-context-panel\\\"]")?.hidden === false',
  5_000, 'inspector expanded state and panel visibility');
  const desktop = await evalJs('(() => {'
    + 'const root = document.querySelector("[data-testid=\\\"chat-workbench\\\"]");'
    + 'const sidebar = document.querySelector(".workspace-sidebar");'
    + 'const panel = document.querySelector("[data-testid=\\\"chat-context-panel\\\"]");'
    + 'const composer = root?.querySelector(".chat-input");'
    + 'return { viewport: innerWidth, shellFits: document.documentElement.scrollWidth <= innerWidth,'
    + 'sidebarWidth: Math.round(sidebar?.getBoundingClientRect().width ?? 0),'
    + 'panelVisible: !!panel && panel.getClientRects().length > 0,'
    + 'composerVisible: !!composer && composer.getClientRects().length > 0 };'
    + '})()');
  assert.ok(desktop.shellFits, 'desktop shell must not overflow horizontally: ' + JSON.stringify(desktop));
  assert.ok(desktop.panelVisible && desktop.composerVisible, 'desktop inspector and composer are both visible');
  await capture('workbench-chat-desktop-inspector-1440x900.png');

  // Return the desktop inspector to a predictable closed state and capture
  // the full workbench with navigation, chat and composer in view.
  assert.equal(await clickTestId('chat-context-toggle'), true, 'close the session inspector');
  await waitFor('document.querySelector("[data-testid=\\\"chat-context-panel\\\"]")?.hidden === true',
    5_000, 'inspector closed');
  await capture('workbench-chat-desktop-1440x900.png');

  await cdp.cdpCall('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  });
  await sleep(500);
  await evalJs('(() => { const body = document.querySelector(".chat-body"); const message = [...document.querySelectorAll(".msg.user")].at(-1); if (!body || !message) return false; message.scrollIntoView({ block: "end" }); return true; })()');
  await waitFor('!!document.querySelector(".msg.user [data-testid^=\\\"copy-user-turn-\\\"]")',
    5_000, 'user-turn copy action remains mounted at phone width');
  assert.equal(await evalJs('document.documentElement.scrollWidth <= innerWidth'), true,
    'phone Chat with the copy action has no horizontal overflow');
  const phoneMessageWidth = await evalJs('(() => {'
    + 'const message = [...document.querySelectorAll(".msg.user")].at(-1);'
    + 'return message ? getComputedStyle(message).maxWidth : "";'
    + '})()');
  assert.equal(phoneMessageWidth, '92%', 'phone user bubble keeps its 92% maximum width after log nesting');
  await capture('workbench-chat-user-turn-copy-phone-390x844.png');
  const collapseState = await evalJs('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded")');
  if (collapseState !== 'false') {
    assert.equal(await clickTestId('sidebar-collapse-toggle'), true, 'collapse the workspace navigation on phone');
  }
  await waitFor('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "false"'
    + ' && document.querySelector(".workspace-sidebar-scroll")?.getClientRects().length === 0',
  5_000, 'phone navigation collapsed and controlled region hidden');
  const phoneCollapsed = await evalJs('(() => {'
    + 'const sidebar = document.querySelector(".workspace-sidebar");'
    + 'const chatHeader = document.querySelector(".workspace-chat-header");'
    + 'const title = chatHeader?.querySelector(".chat-header-title");'
    + 'const context = chatHeader?.querySelector("[data-testid=\\\"chat-context-toggle\\\"]");'
    + 'const toolbar = document.querySelector("[data-testid=\\\"chat-session-toolbar\\\"]");'
    + 'const more = toolbar?.querySelector("[data-testid=\\\"chat-session-more\\\"]");'
    + 'const titleRect = title?.getBoundingClientRect(), contextRect = context?.getBoundingClientRect();'
    + 'return { viewport: innerWidth, pageFits: document.documentElement.scrollWidth <= innerWidth,'
    + 'composerVisible: !!document.querySelector(".chat-input textarea")?.getClientRects().length,'
    + 'headerHeight: Math.round(sidebar?.getBoundingClientRect().height ?? 0),'
    + 'chatHeaderHeight: Math.round(chatHeader?.getBoundingClientRect().height ?? 0),'
    + 'contextSharesHeaderRow: !!titleRect && !!contextRect && Math.abs((titleRect.top + titleRect.bottom) / 2 - (contextRect.top + contextRect.bottom) / 2) < 12,'
    + 'sessionToolbarHeight: Math.round(toolbar?.getBoundingClientRect().height ?? 0),'
    + 'moreActionsPresent: !!more }; })()');
  assert.ok(phoneCollapsed.pageFits, 'collapsed phone workbench has no horizontal overflow: ' + JSON.stringify(phoneCollapsed));
  assert.ok(phoneCollapsed.composerVisible, 'composer remains available with the phone drawer collapsed');
  assert.ok(phoneCollapsed.headerHeight <= 60, 'collapsed mobile workspace is a compact header');
  assert.ok(phoneCollapsed.chatHeaderHeight <= 68, 'Chat title, model action and context toggle remain one compact header row: ' + JSON.stringify(phoneCollapsed));
  assert.equal(phoneCollapsed.contextSharesHeaderRow, true, 'context control shares the Chat title row instead of wrapping below it');
  assert.ok(phoneCollapsed.sessionToolbarHeight <= 42, 'session tools occupy one compact toolbar row: ' + JSON.stringify(phoneCollapsed));
  assert.equal(phoneCollapsed.moreActionsPresent, true, 'secondary session actions remain available behind More');
  await capture('workbench-chat-mobile-collapsed-390x844.png');

  // Open the drawer and ensure its scroll region really scrolls rather than
  // clipping tools / routes in an inaccessible overflow-hidden parent.
  assert.equal(await clickTestId('sidebar-collapse-toggle'), true, 'expand the phone navigation');
  await waitFor('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "true"'
    + ' && document.querySelector(".workspace-sidebar-scroll")?.getClientRects().length > 0',
  5_000, 'phone navigation expanded');
  const phoneExpanded = await evalJs('(() => {'
    + 'const region = document.querySelector(".workspace-sidebar-scroll");'
    + 'const composer = document.querySelector(".chat-input");'
    + 'return { pageFits: document.documentElement.scrollWidth <= innerWidth,'
    + 'overflowY: getComputedStyle(region).overflowY,'
    + 'navCount: document.querySelectorAll(".workspace-primary-nav .workspace-nav-row").length,'
    + 'composerVisible: !!composer && composer.getClientRects().length > 0,'
    + 'regionClientHeight: region.clientHeight, regionScrollHeight: region.scrollHeight };'
    + '})()');
  assert.ok(phoneExpanded.pageFits, 'expanded phone workbench has no horizontal overflow: ' + JSON.stringify(phoneExpanded));
  assert.equal(phoneExpanded.overflowY, 'auto', 'expanded phone drawer exposes a real scroll container');
  assert.ok(phoneExpanded.navCount >= 7, 'all seven primary workspaces remain available on phone');
  assert.ok(phoneExpanded.composerVisible, 'expanding navigation does not remove the Chat surface');
  assert.ok(phoneExpanded.regionScrollHeight > phoneExpanded.regionClientHeight, 'expanded drawer content exceeds its viewport and can be scrolled: ' + JSON.stringify(phoneExpanded));
  await capture('workbench-chat-mobile-expanded-390x844.png');

  // The inspector is a side sheet over history, never over the composer.
  assert.equal(await clickTestId('sidebar-collapse-toggle'), true, 'collapse phone navigation again');
  await waitFor('document.querySelector("[data-testid=\\\"sidebar-collapse-toggle\\\"]")?.getAttribute("aria-expanded") === "false"',
    5_000, 'phone navigation re-collapsed');
  assert.equal(await clickTestId('chat-context-toggle'), true, 'open phone session inspector');
  await waitFor('document.querySelector("[data-testid=\\\"chat-context-toggle\\\"]")?.getAttribute("aria-expanded") === "true"',
    5_000, 'phone inspector open');
  const phoneInspector = await evalJs('(() => {'
    + 'const panel = document.querySelector(".chat-context-panel");'
    + 'const composer = document.querySelector(".chat-input");'
    + 'if (!panel || !composer) return null;'
    + 'const a = panel.getBoundingClientRect(), b = composer.getBoundingClientRect();'
    + 'const overlap = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));'
    + 'return { pageFits: document.documentElement.scrollWidth <= innerWidth,'
    + 'panelVisible: panel.getClientRects().length > 0, composerVisible: composer.getClientRects().length > 0,'
    + 'overlap, composerTop: Math.round(b.top), panelBottom: Math.round(a.bottom) };'
    + '})()');
  assert.ok(phoneInspector && phoneInspector.pageFits, 'phone inspector does not cause page overflow: ' + JSON.stringify(phoneInspector));
  assert.ok(phoneInspector.panelVisible && phoneInspector.composerVisible, 'phone inspector and composer remain visible');
  assert.ok(phoneInspector.overlap <= 1, 'phone inspector must not cover composer: ' + JSON.stringify(phoneInspector));
  await capture('workbench-chat-mobile-inspector-390x844.png');

  const output = path.join(REPO, 'artifacts', 'ui-acceptance', 'workbench-chat');
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, 'workbench-chat-accessibility-tree.json'), JSON.stringify({
    chat: populatedChatAxNodes,
    commandPalette: paletteAxNodes,
    deletionDialog: dialogAxNodes,
  }, null, 2) + '\n');
  const manifest = {
    route: 'chat',
    revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim(),
    eventRevision: process.env.GITHUB_SHA || null,
    runtime: 'real Electron renderer via Chromium DevTools Protocol',
    profile: 'fresh isolated sample-agent profile; no existing user data',
    viewports: { desktop: '1440x900', phone: '390x844' },
    checks: [
      'primary Chat route and persistent workspace navigation',
      'native Tools & Destinations disclosure and filter interaction',
      'session inspector aria-expanded / controlled-panel visibility',
      'mobile drawer collapsed and expanded behavior',
      'mobile drawer scroll container and all primary routes',
      'mobile inspector does not overlap the composer',
      'named composer and live conversation log',
      'starter prompts insert editable text without sending and restore composer focus',
      'command palette dialog / combobox / listbox semantics, active-descendant and focus return',
      'Chat scroll-follow preserves the reader position while new messages arrive',
      'populated Chat transcript hydrated from persisted BotMemory (no mock DOM)',
      'real user-turn copy success and clipboard rejection announced by a persistent Chromium status region',
      'rejected icon menu and starter-card layout absent',
    ],
    screenshots: [
      'workbench-chat-empty-starter-prompts-1440x900.png',
      'workbench-command-palette-desktop-1440x900.png',
      'workbench-chat-desktop-1440x900.png',
      'workbench-chat-desktop-inspector-1440x900.png',
      'workbench-chat-user-turn-copy-desktop-1440x900.png',
      'workbench-chat-user-turn-copy-phone-390x844.png',
      'workbench-chat-mobile-collapsed-390x844.png',
      'workbench-chat-mobile-expanded-390x844.png',
      'workbench-chat-mobile-inspector-390x844.png',
      'workbench-chat-accessibility-tree.json',
    ],
  };
  fs.writeFileSync(path.join(output, 'workbench-chat-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
});
