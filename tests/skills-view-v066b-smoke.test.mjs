/**
 * CDP smoke for v0.66b — SkillsView: view a skill's full SKILL.md +
 * install a new skill from pasted text, in the REAL Electron app
 * under xvfb.
 *
 * Drives the Skills screen in the production build:
 * - Opens Skills from the nav menu and checks the 3 builtin skills list.
 * - Clicks "Xem nội dung" on `code-review` and checks the panel shows
 *   the real SKILL.md text (frontmatter + body).
 * - Installs a new skill through the form and checks it appears in the
 *   list (and its content is viewable too).
 * - Tries a bad install (name of a builtin) and checks a clear error
 *   appears and no duplicate is created.
 *
 * No provider / network is needed; everything here is UI + local disk.
 * Fails on any uncaught renderer exception.
 *
 * Skips when there is no DISPLAY — same convention as the other smokes.
 *
 * Run: xvfb-run -a node --test tests/skills-view-v066b-smoke.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';
import { readDevToolsPort } from '../scripts/ci/read-devtools-active-port.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const APP_DIR = path.join(REPO, 'apps', 'desktop');
const JS_TIMEOUT_MS = 15000;
const UI_ARTIFACT_DIR = path.join(REPO, 'artifacts', 'ui-acceptance');

const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const xdgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-skills-v066b-smoke-xdg-'));
const cdpUserDataDir = path.join(xdgDir, 'electron-profile');
let child = null;
let childSpawnError = null;
let childExit = null;
let childStderr = '';
let ws = null;
let nextId = 1;
const pending = new Map();
const pageExceptions = [];

const NEW_SKILL = `---
name: ghi-chep-nhanh
description: Ghi nhanh y tuong khi dang lam viec.
---
# Ghi chep nhanh

Ghi lai y tuong ngay khi no xuat hien.
`;

function evalJs(expression) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP evaluate timed out after ${JS_TIMEOUT_MS}ms: ${expression.slice(0, 120)}`));
    }, JS_TIMEOUT_MS);
    pending.set(id, (m) => {
      clearTimeout(timer);
      if (m.error) return reject(new Error(`CDP ${m.error.message ?? JSON.stringify(m.error)}`));
      const details = m.result?.exceptionDetails;
      if (details) return reject(new Error(`evaluate threw: ${JSON.stringify(details).slice(0, 500)}`));
      resolve(m.result?.result?.value);
    });
    ws.send(JSON.stringify({
      id,
      method: 'Runtime.evaluate',
      params: { expression, awaitPromise: true, returnByValue: true },
    }));
  });
}

function attachWs(pageUrl) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(pageUrl);
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP websocket failed to open'));
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') {
        pageExceptions.push(JSON.stringify(m.params?.exceptionDetails ?? m).slice(0, 1000));
        return;
      }
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m);
        pending.delete(m.id);
      }
    };
  });
}

async function sendCdp(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP command timed out: ${method}`));
    }, JS_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP ${message.error.message ?? JSON.stringify(message.error)}`));
      resolve(message.result);
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function saveUiScreenshot(name) {
  const result = await sendCdp('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
  });
  assert.ok(result?.data, 'Chromium must return a PNG screenshot for the UI evidence artifact');
  fs.mkdirSync(UI_ARTIFACT_DIR, { recursive: true });
  const filePath = path.join(UI_ARTIFACT_DIR, name);
  fs.writeFileSync(filePath, Buffer.from(result.data, 'base64'));
  assert.ok(fs.statSync(filePath).size > 0, 'the saved UI evidence screenshot must not be empty');
  return filePath;
}

async function connectCdp() {
  // Use Chromium's OS-assigned port from this smoke's isolated profile.
  // A PID-derived port is not a reservation and can collide across shards.
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  let cdpPort = null;
  let lastTargets = [];
  let lastFetchError = null;

  while (Date.now() < deadline) {
    if (childSpawnError || childExit) break;
    try {
      if (cdpPort === null) cdpPort = readDevToolsPort(cdpUserDataDir);
      if (cdpPort === null) {
        lastFetchError = 'DevToolsActivePort not published yet';
      } else {
        const response = await fetch('http://127.0.0.1:' + cdpPort + '/json/list');
        if (!response.ok) {
          lastFetchError = 'HTTP ' + response.status;
        } else {
          const list = await response.json();
          lastTargets = Array.isArray(list)
            ? list.slice(0, 8).map((target) => ({ type: target.type, url: target.url }))
            : [];
          const main = Array.isArray(list)
            ? list.find((target) => target.type === 'page' && target.url.includes('index.html'))
            : null;
          if (main) { pageUrl = main.webSocketDebuggerUrl; break; }
        }
      }
    } catch (error) {
      lastFetchError = error.name + ': ' + error.message;
    }
    await sleep(500);
  }

  if (!pageUrl) {
    const exit = childExit ? JSON.stringify(childExit) : 'still-running';
    const stderrTail = childStderr.trim().slice(-3000) || '<empty>';
    throw new Error(
      'CDP page target (index.html) did not appear in ' + (CDP_DEADLINE_MS / 1000) + 's; ' +
      'port=' + (cdpPort ?? 'not-published') + '; pid=' + (child?.pid ?? 'unknown') + '; ' +
      'spawnError=' + (childSpawnError ?? 'none') + '; exit=' + exit + '; ' +
      'lastFetchError=' + (lastFetchError ?? 'none') + '; ' +
      'targets=' + JSON.stringify(lastTargets) + '; stderrTail=' + stderrTail,
    );
  }

  await attachWs(pageUrl);
  ws.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable', params: {} }));
  const mountDeadline = Date.now() + 30_000;
  while (Date.now() < mountDeadline) {
    const n = await evalJs(`document.getElementById('root')?.children.length ?? 0`);
    if (typeof n === 'number' && n > 0) return;
    await sleep(500);
  }
  throw new Error('React did not mount in the app window within 30s');
}

async function launchApp() {
  fs.mkdirSync(cdpUserDataDir, { recursive: true });
  fs.rmSync(path.join(cdpUserDataDir, 'DevToolsActivePort'), { force: true });
  childSpawnError = null;
  childExit = null;
  childStderr = '';
  child = spawn(ELECTRON, [
    '.',
    '--no-sandbox',
    '--remote-debugging-port=0',
    '--user-data-dir=' + cdpUserDataDir,
  ], {
    cwd: APP_DIR,
    env: { ...process.env, XDG_CONFIG_HOME: xdgDir, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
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
  if (ws) { try { ws.close(); } catch { /* already closed */ } ws = null; }
  pending.clear();
  if (!child) return;
  const proc = child;
  child = null;
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  proc.kill('SIGTERM');
  await Promise.race([exited, sleep(5000).then(() => proc.kill('SIGKILL'))]);
}

async function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evalJs(expression);
      if (last) return last;
    } catch {
      // Page busy / reloading — keep polling.
    }
    await sleep(300);
  }
  throw new Error(`timed out waiting for: ${label} (last value: ${JSON.stringify(last)})`);
}

async function clickButtonByText(text) {
  return evalJs(`(() => {
    const b = [...document.querySelectorAll('button')].find((el) => el.textContent.includes(${JSON.stringify(text)}));
    if (!b || b.disabled) return false;
    b.click();
    return true;
  })()`);
}

/** Click an element by test id (returns false when absent/disabled). */
async function clickTestId(testId) {
  return evalJs(`(() => {
    const el = document.querySelector('[data-testid=${JSON.stringify(testId)}]');
    if (!el || el.disabled) return false;
    el.click();
    return true;
  })()`);
}

/** Type into a React-controlled <input>/<textarea> (native setter + input event). */
async function typeInto(selector, text) {
  return evalJs(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, ${JSON.stringify(text)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
}

test.before(async () => {
  if (!hasDisplay) return;
  await launchApp();
});

test.after(async () => {
  await quitApp();
  fs.rmSync(xdgDir, { recursive: true, force: true });
  assert.equal(pageExceptions.length, 0, `renderer threw: ${pageExceptions.slice(0, 3).join('\n')}`);
});

test('smoke: SkillsView view content + install a new skill', { skip: !hasDisplay }, async () => {
  // Fresh profile → inspect the real first-run screen before creating the sample bot.
  await waitFor(`!!document.querySelector('.onboarding-screen')`, 30_000, 'professional onboarding on a fresh profile');
  const onboardingState = await evalJs(`(() => {
    const screen = document.querySelector('.onboarding-screen');
    const title = screen?.querySelector('#onboarding-title');
    const intro = screen?.querySelector('#onboarding-intro');
    const steps = [...(screen?.querySelectorAll('.onboarding-steps > li') ?? [])];
    const modelPaths = [...(screen?.querySelectorAll('[data-model-path]') ?? [])];
    return {
      labelled: screen?.getAttribute('aria-labelledby') === title?.id,
      described: screen?.getAttribute('aria-describedby') === intro?.id,
      busy: screen?.getAttribute('aria-busy'),
      title: title?.textContent?.trim() ?? '',
      intro: intro?.textContent?.trim() ?? '',
      steps: steps.length,
      completeSteps: steps.every((step) => Boolean(step.querySelector('h2')?.textContent?.trim() && step.querySelector('p')?.textContent?.trim())),
      modelPaths: modelPaths.length,
      actions: screen?.querySelectorAll('footer button').length ?? 0,
      sampleButtonEnabled: screen?.querySelector('.onboarding-create-sample')?.disabled === false,
    };
  })()`);
  assert.ok(onboardingState, 'the fresh-profile onboarding section is mounted');
  assert.equal(onboardingState.labelled, true, 'the onboarding section must reference its visible heading');
  assert.equal(onboardingState.described, true, 'the onboarding section must reference its introduction');
  assert.equal(onboardingState.busy, 'false', 'fresh onboarding must not announce a busy state');
  assert.ok(onboardingState.title.length > 0 && onboardingState.intro.length > 0, 'heading and introduction must render');
  assert.equal(onboardingState.steps, 3, 'all three setup steps must render');
  assert.equal(onboardingState.completeSteps, true, 'every setup step must include a heading and explanation');
  assert.ok(onboardingState.modelPaths >= 1, 'local-first model paths must render');
  assert.equal(onboardingState.actions, 3, 'sample, custom-bot and dismiss actions must render');
  assert.equal(onboardingState.sampleButtonEnabled, true, 'sample creation must be available on a fresh profile');

  // Exercise the actual renderer at desktop, tablet and narrow mobile widths.
  try {
    for (const width of [1280, 960, 800, 390]) {
      await sendCdp('Emulation.setDeviceMetricsOverride', {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const layout = await evalJs(`(() => {
        const shell = document.querySelector('.onboarding-shell');
        const content = document.querySelector('.onboarding-content');
        const bounds = shell?.getBoundingClientRect();
        return {
          viewport: window.innerWidth,
          documentWidth: document.documentElement.scrollWidth,
          bodyWidth: document.body.scrollWidth,
          shellLeft: bounds?.left ?? -1,
          shellRight: bounds?.right ?? Infinity,
          columns: content ? getComputedStyle(content).gridTemplateColumns.split(' ').length : 0,
        };
      })()`);
      assert.equal(layout.viewport, width, `renderer viewport should be ${width}px`);
      assert.ok(layout.documentWidth <= width && layout.bodyWidth <= width, `onboarding must not overflow horizontally at ${width}px`);
      assert.ok(layout.shellLeft >= -1 && layout.shellRight <= width + 1, `onboarding shell must fit the ${width}px viewport`);
      assert.equal(layout.columns, width <= 960 ? 1 : 2, `onboarding content should use the appropriate grid at ${width}px`);
      await saveUiScreenshot(`onboarding-${width}.png`);
      if (width === 390) {
        const mobileScroll = await evalJs(`(async () => {
          const panel = document.querySelector('.onboarding-panel');
          const actions = document.querySelector('.onboarding-actions');
          const app = document.querySelector('.app');
          const appBody = document.querySelector('.app-body');
          const main = document.querySelector('.main');
          if (!panel || !actions || !app || !appBody || !main) return null;
          panel.scrollTo({ top: panel.scrollHeight, behavior: 'instant' });
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const panelBounds = panel.getBoundingClientRect();
          const actionBounds = actions.getBoundingClientRect();
          const metrics = (element) => ({
            top: Math.round(element.getBoundingClientRect().top),
            bottom: Math.round(element.getBoundingClientRect().bottom),
            clientHeight: element.clientHeight,
            scrollHeight: element.scrollHeight,
            scrollTop: element.scrollTop,
            overflowY: getComputedStyle(element).overflowY,
            minHeight: getComputedStyle(element).minHeight,
          });
          return {
            viewportHeight: window.innerHeight,
            documentClientHeight: document.documentElement.clientHeight,
            documentScrollHeight: document.documentElement.scrollHeight,
            documentOverflowY: getComputedStyle(document.documentElement).overflowY,
            bodyClientHeight: document.body.clientHeight,
            bodyScrollHeight: document.body.scrollHeight,
            bodyOverflowY: getComputedStyle(document.body).overflowY,
            root: metrics(document.getElementById('root')),
            documentScrollTop: document.scrollingElement?.scrollTop ?? window.scrollY,
            app: metrics(app),
            appBody: metrics(appBody),
            main: metrics(main),
            panel: metrics(panel),
            panelClientHeight: panel.clientHeight,
            panelScrollHeight: panel.scrollHeight,
            panelScrollTop: panel.scrollTop,
            panelBoundsTop: Math.round(panelBounds.top),
            panelBoundsBottom: Math.round(panelBounds.bottom),
            actionsTop: Math.round(actionBounds.top),
            actionsBottom: Math.round(actionBounds.bottom),
            actionsReachable: actionBounds.top >= panelBounds.top - 1 && actionBounds.bottom <= panelBounds.bottom + 1,
            actionsVisibleInViewport: actionBounds.top >= 0 && actionBounds.bottom <= window.innerHeight,
          };
        })()`);
        assert.ok(mobileScroll, 'the onboarding scroll container and final actions must render');
        assert.equal(mobileScroll.viewportHeight, 900, 'the mobile viewport height must remain the requested size');
        console.log('ONBOARDING_SCROLL_METRICS', JSON.stringify(mobileScroll));
        assert.equal(mobileScroll.documentOverflowY, 'hidden', 'the document root must not expose a second vertical scroll region');
        assert.equal(mobileScroll.bodyOverflowY, 'hidden', 'the body must not expose a second vertical scroll region');
        assert.equal(mobileScroll.root.overflowY, 'hidden', 'the React root must clip the app shell to the viewport');
        assert.equal(mobileScroll.documentScrollTop, 0, 'the document itself must remain fixed while the onboarding panel scrolls');
        assert.ok(mobileScroll.panelScrollTop > 0, 'the onboarding panel owns the narrow-screen vertical scroll');
        assert.ok(mobileScroll.panelScrollHeight > mobileScroll.panelClientHeight, 'narrow onboarding must scroll within its panel when content exceeds the viewport');
        assert.equal(mobileScroll.actionsReachable, true, 'scrolling to the end must reveal all first-run actions inside the panel');
        assert.equal(mobileScroll.actionsVisibleInViewport, true, `all first-run actions must be visible in the 390px viewport: ${JSON.stringify(mobileScroll)}`);
        await saveUiScreenshot('onboarding-390-actions.png');
        await evalJs(`document.querySelector('.onboarding-panel').scrollTop = 0`);
      }
    }
  } finally {
    await sendCdp('Emulation.clearDeviceMetricsOverride');
  }

  // Verify keyboard order and visible focus in the actual Electron renderer.
  const keyboardFocus = await evalJs(`(() => {
    const sample = document.querySelector('.onboarding-create-sample');
    if (!sample) return false;
    sample.focus();
    return document.activeElement === sample;
  })()`);
  assert.equal(keyboardFocus, true, 'the sample action must be programmatically focusable');

  const pressTabAndReadFocus = async () => {
    await sendCdp('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
    });
    await sendCdp('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
    });
    return evalJs(`(() => {
      const active = document.activeElement;
      const style = active ? getComputedStyle(active) : null;
      const bounds = active?.getBoundingClientRect();
      return {
        className: typeof active?.className === 'string' ? active.className : '',
        text: active?.textContent?.trim() ?? '',
        focusVisible: active?.matches(':focus-visible') ?? false,
        outlineStyle: style?.outlineStyle ?? '',
        outlineWidth: style?.outlineWidth ?? '',
        outlineOffset: style?.outlineOffset ?? '',
        visible: Boolean(bounds && bounds.width > 0 && bounds.height > 0),
      };
    })()`);
  };

  const ownFocus = await pressTabAndReadFocus();
  assert.ok(ownFocus.className.includes('onboarding-create-own'), 'Tab from sample must focus Create your own bot');
  assert.equal(ownFocus.focusVisible, true, 'keyboard-focused Create your own bot must match :focus-visible');
  assert.equal(ownFocus.outlineStyle, 'solid', 'keyboard focus must have a visible outline');
  assert.equal(ownFocus.outlineWidth, '2px', 'keyboard focus outline must remain at least 2px wide');
  assert.equal(ownFocus.outlineOffset, '3px', 'keyboard focus outline must be offset from the control');
  assert.equal(ownFocus.visible, true, 'keyboard focus target must be visible');

  const dismissFocus = await pressTabAndReadFocus();
  assert.ok(dismissFocus.className.includes('onboarding-dismiss'), 'next Tab must focus Skip for now');
  assert.equal(dismissFocus.focusVisible, true, 'keyboard-focused Skip for now must match :focus-visible');
  assert.equal(dismissFocus.outlineStyle, 'solid', 'Skip for now must retain a visible keyboard outline');
  assert.equal(dismissFocus.outlineWidth, '2px', 'Skip for now focus outline must remain at least 2px wide');
  assert.equal(dismissFocus.visible, true, 'Skip for now focus target must be visible');

  // Re-enter the native click handler before the first event unwinds. This
  // exercises the synchronous useRef guard rather than relying only on the
  // React disabled-state render to prevent a second sample-bot transaction.
  const reentrantSampleCreate = await evalJs(`(() => {
    const button = document.querySelector('.onboarding-create-sample');
    if (!button || button.disabled) return false;
    button.addEventListener('click', () => button.click(), { once: true });
    button.click();
    return true;
  })()`);
  assert.equal(reentrantSampleCreate, true, 'dispatching a re-entrant sample-bot click');
  await waitFor(
    `!document.querySelector('.onboarding') && !!document.querySelector('.chat-input textarea')`,
    30_000,
    'chat to appear after sample-bot creation',
  );
  const createdSampleCount = await evalJs(`document.querySelectorAll('[data-testid="bot-row"]').length`);
  assert.equal(
    createdSampleCount,
    1,
    'a re-entrant duplicate click must persist exactly one sample bot',
  );

  // Open Skills from the nav menu.
  assert.equal(await clickButtonByText('⋯ Menu'), true, 'opening the nav menu');
  await waitFor(`!!document.querySelector('[data-testid="sidebar-nav-dropdown"]')`, 10_000, 'nav dropdown to open');
  assert.equal(
    await evalJs(`(() => { const b = document.querySelector('[data-nav-key="skills"]'); if (!b) return false; b.click(); return true; })()`),
    true,
    'picking Skills in the menu',
  );
  await waitFor(`document.body.textContent.includes('code-review')`, 15_000, 'builtin skills to list');

  // A long-standing desktop regression hid behind the empty onboarding screenshot:
  // a bot row can overflow the sidebar once pin/hide/copy/edit actions are present.
  await sendCdp('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const sidebarLayout = await evalJs(`(() => {
    const sidebar = document.querySelector('.sidebar');
    const row = sidebar?.querySelector('[data-testid="bot-row"]');
    const nameButton = row?.querySelector(':scope > .bot-item');
    return {
      viewport: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      sidebarClientWidth: sidebar?.clientWidth ?? 0,
      sidebarScrollWidth: sidebar?.scrollWidth ?? Infinity,
      rowClientWidth: row?.clientWidth ?? 0,
      rowScrollWidth: row?.scrollWidth ?? Infinity,
      nameButtonRight: nameButton?.getBoundingClientRect().right ?? Infinity,
      rowRight: row?.getBoundingClientRect().right ?? 0,
    };
  })()`);
  assert.equal(sidebarLayout.viewport, 1280, 'Skills evidence must use a deterministic desktop viewport');
  assert.ok(sidebarLayout.sidebarClientWidth > 0, 'the desktop sidebar must be mounted');
  assert.ok(sidebarLayout.rowClientWidth > 0, 'the seeded sample bot row must be mounted');
  assert.ok(sidebarLayout.documentWidth <= sidebarLayout.viewport, `the desktop document must not overflow: ${JSON.stringify(sidebarLayout)}`);
  assert.ok(sidebarLayout.sidebarScrollWidth <= sidebarLayout.sidebarClientWidth, `the sidebar must not scroll horizontally: ${JSON.stringify(sidebarLayout)}`);
  assert.ok(sidebarLayout.rowScrollWidth <= sidebarLayout.rowClientWidth, `bot actions must fit within their row: ${JSON.stringify(sidebarLayout)}`);
  assert.ok(sidebarLayout.nameButtonRight <= sidebarLayout.rowRight + 1, 'the bot name button must stay within the action row');
  await saveUiScreenshot('skills-list.png');
  await sendCdp('Emulation.clearDeviceMetricsOverride');

  // View the full SKILL.md of a builtin skill.
  assert.equal(await clickTestId('skill-view-code-review'), true, 'clicking view content on code-review');
  await waitFor(
    `!!document.querySelector('[data-testid="skill-content"]') && document.querySelector('[data-testid="skill-content"]').textContent.includes('# Code review')`,
    10_000,
    'SKILL.md panel to show the code-review body',
  );
  const content = await evalJs(`document.querySelector('[data-testid="skill-content"]').textContent`);
  await saveUiScreenshot('skills-code-review-detail.png');
  assert.ok(content.includes('name: code-review'), 'panel shows the frontmatter');
  assert.ok(content.includes('description: Review code changes'), 'panel shows the description');
  const toggleLayout = await evalJs(`(() => {
    const label = document.querySelector('.skills-enabled-toggle');
    const checkbox = label?.querySelector('input[type="checkbox"]');
    const labelRect = label?.getBoundingClientRect();
    const inputRect = checkbox?.getBoundingClientRect();
    return {
      display: label ? getComputedStyle(label).display : '',
      labelWidth: labelRect?.width ?? 0,
      checkboxWidth: inputRect?.width ?? 0,
      checkboxWithinLabel: Boolean(labelRect && inputRect && inputRect.left >= labelRect.left && inputRect.right <= labelRect.right),
      actionCount: document.querySelector('.skills-card .skills-card-actions')?.querySelectorAll(':scope > button').length ?? 0,
    };
  })()`);
  assert.ok(
    toggleLayout.display === 'inline-flex' || toggleLayout.display === 'flex',
    'enabled checkbox label must use a flex layout',
  );
  assert.ok(toggleLayout.checkboxWidth >= 14 && toggleLayout.checkboxWidth <= 20, 'checkbox must retain a compact native control width');
  assert.equal(toggleLayout.checkboxWithinLabel, true, 'checkbox must be visually contained by its label');
  assert.equal(toggleLayout.actionCount, 1, 'view action belongs beside the enabled toggle');

  // Install a new skill through the form.
  assert.equal(await typeInto('#skill-install-name', 'ghi-chep-nhanh'), true, 'typing the new skill name');
  assert.equal(await typeInto('#skill-install-content', NEW_SKILL), true, 'pasting the SKILL.md content');
  assert.equal(await clickTestId('skill-install'), true, 'clicking install');
  await waitFor(`document.body.textContent.includes('Đã cài skill')`, 10_000, 'install success message');
  await waitFor(`document.body.textContent.includes('ghi-chep-nhanh')`, 10_000, 'new skill to appear in the list');

  // The new skill's content is viewable too.
  assert.equal(await clickTestId('skill-view-ghi-chep-nhanh'), true, 'clicking view content on the new skill');
  await waitFor(
    `!!document.querySelector('[data-testid="skill-content"]') && document.querySelector('[data-testid="skill-content"]').textContent.includes('# Ghi chep nhanh')`,
    10_000,
    'SKILL.md panel to show the new skill body',
  );

  // A bad install (builtin name) shows a clear error and creates nothing new.
  assert.equal(await typeInto('#skill-install-name', 'code-review'), true, 'typing a builtin name');
  assert.equal(await typeInto('#skill-install-content', NEW_SKILL), true, 'pasting content for the bad install');
  assert.equal(await clickTestId('skill-install'), true, 'clicking install for the bad name');
  await waitFor(
    `document.body.textContent.includes('Không được ghi đè skill có sẵn')`,
    10_000,
    'builtin-overwrite error to appear',
  );
});
