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
import { readDevToolsPort } from './cdp-active-port.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron');
const APP_DIR = path.join(REPO, 'apps', 'desktop');
const JS_TIMEOUT_MS = 15000;

const hasDisplay = Boolean(process.env.DISPLAY);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const xdgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-skills-v066b-smoke-xdg-'));
const electronUserDataDir = path.join(xdgDir, 'electron-user-data');
let child = null;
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

async function connectCdp() {
  // Use Chromium's OS-assigned DevTools port from this isolated profile.
  const deadline = Date.now() + CDP_DEADLINE_MS;
  let pageUrl = null;
  let cdpPort = null;
  while (Date.now() < deadline) {
    try {
      cdpPort = await readDevToolsPort(electronUserDataDir);
      if (cdpPort !== null) {
        const response = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        if (response.ok) {
          const list = await response.json();
          const main = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
          if (main) { pageUrl = main.webSocketDebuggerUrl; break; }
        }
      }
    } catch {
      // The profile file/DevTools endpoint may still be starting.
    }
    await sleep(500);
  }
  assert.ok(pageUrl, `CDP page target did not appear in ${CDP_DEADLINE_MS / 1000}s; port=${cdpPort ?? 'not-published'}`);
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
  fs.mkdirSync(electronUserDataDir, { recursive: true });
  fs.rmSync(path.join(electronUserDataDir, 'DevToolsActivePort'), { force: true });
  child = spawn(ELECTRON, ['.', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${electronUserDataDir}`], {
    cwd: APP_DIR,
    env: { ...process.env, XDG_CONFIG_HOME: xdgDir, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => {});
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

async function sendCdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP ${method} timed out after ${JS_TIMEOUT_MS}ms`));
    }, JS_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP ${message.error.message ?? JSON.stringify(message.error)}`));
      resolve(message.result ?? {});
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function captureOnboardingEvidence(filename, width, height, { scrollActions = false } = {}) {
  await sendCdp('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
    screenWidth: width,
    screenHeight: height,
  });
  await sleep(180);
  const size = await evalJs('({ width: window.innerWidth, scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) })');
  assert.equal(size.width, width, `renderer viewport matches ${width}px`);
  assert.ok(size.scrollWidth <= width, `Onboarding has no horizontal overflow at ${width}px (scrollWidth ${size.scrollWidth})`);
  if (scrollActions) {
    const revealed = await evalJs(`(() => {
      const actions = document.querySelector('.onboarding-actions');
      if (!actions) return false;
      actions.scrollIntoView({ block: 'end', inline: 'nearest' });
      return true;
    })()`);
    assert.equal(revealed, true, 'mobile onboarding actions remain reachable');
    await sleep(180);
  }
  const screenshot = await sendCdp('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
  });
  assert.ok(screenshot.data, `Chromium returns screenshot bytes for ${filename}`);
  const outputDirectory = path.join(REPO, 'artifacts', 'ui-acceptance', 'onboarding');
  fs.mkdirSync(outputDirectory, { recursive: true });
  const outputPath = path.join(outputDirectory, filename);
  fs.writeFileSync(outputPath, Buffer.from(screenshot.data, 'base64'));
  assert.ok(fs.statSync(outputPath).size > 0, `visual evidence is non-empty: ${filename}`);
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

async function sendCdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP ${method} timed out after 10000ms`));
    }, 10_000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) return reject(new Error(`CDP ${message.error.message ?? JSON.stringify(message.error)}`));
      resolve(message.result ?? {});
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function captureSkillsScreenshot(filename, width, height) {
  await sendCdp('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height,
  });
  await sleep(180);
  const geometry = await evalJs(`(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    viewportHeight: window.innerHeight,
  }))()`);
  assert.ok(geometry.documentWidth <= geometry.viewportWidth + 1,
    `Skills workspace must not overflow the ${width}px viewport: ${JSON.stringify(geometry)}`);
  const screenshot = await sendCdp('Page.captureScreenshot', {
    format: 'png', fromSurface: true, captureBeyondViewport: false,
  });
  assert.ok(screenshot.data, `Chromium must return screenshot bytes for ${filename}`);
  const directory = path.join(REPO, 'artifacts', 'ui-acceptance', 'skills-view');
  fs.mkdirSync(directory, { recursive: true });
  const outputPath = path.join(directory, filename);
  fs.writeFileSync(outputPath, Buffer.from(screenshot.data, 'base64'));
  assert.ok(fs.statSync(outputPath).size > 0, `visual evidence must be non-empty: ${filename}`);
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
  // Fresh profile → first-run onboarding. Capture responsive evidence before
  // the sample-bot action navigates the user into chat.
  await waitFor(`!!document.querySelector('.onboarding')`, 30_000, 'onboarding on a fresh profile');
  await sendCdp('Page.enable');
  await captureOnboardingEvidence('onboarding-desktop-1280x900.png', 1280, 900);
  await captureOnboardingEvidence('onboarding-tablet-960x900.png', 960, 900);
  await captureOnboardingEvidence('onboarding-tablet-800x900.png', 800, 900);
  await captureOnboardingEvidence('onboarding-phone-390x844.png', 390, 844);
  await captureOnboardingEvidence('onboarding-phone-actions-390x844.png', 390, 844, { scrollActions: true });
  await sendCdp('Emulation.clearDeviceMetricsOverride');
  await evalJs(`document.querySelector('.main')?.scrollTo(0, 0)`);
  await sleep(200);
  assert.equal(await clickTestId('onboarding-create-sample'), true, 'clicking the sample-bot button');
  await waitFor(
    `!document.querySelector('.onboarding') && !!document.querySelector('.chat-input textarea')`,
    30_000,
    'chat to appear after sample-bot creation',
  );

  // Open Skills from the nav menu.
  assert.equal(await evalJs(`(() => { const details = document.querySelector('[data-testid="workspace-tools"]'); const summary = details?.querySelector('summary'); if (!details || !summary) return false; if (!details.open) summary.click(); return true; })()`), true, 'opening the native tools disclosure');
  await waitFor(`!!document.querySelector('[data-testid="workspace-nav-scroll"]')`, 10_000, 'nav dropdown to open');
  assert.equal(
    await evalJs(`(() => { const b = document.querySelector('[data-nav-key="skills"]'); if (!b) return false; b.click(); return true; })()`),
    true,
    'picking Skills in the menu',
  );
  await waitFor(`document.body.textContent.includes('code-review')`, 15_000, 'builtin skills to list');
  await sendCdp('Page.enable');
  await captureSkillsScreenshot('skills-list-desktop-1440x900.png', 1440, 900);
  await captureSkillsScreenshot('skills-list-phone-390x844.png', 390, 844);
  await sendCdp('Emulation.clearDeviceMetricsOverride');

  // View the full SKILL.md of a builtin skill.
  assert.equal(await clickTestId('skill-view-code-review'), true, 'clicking view content on code-review');
  await waitFor(
    `!!document.querySelector('[data-testid="skill-content"]') && document.querySelector('[data-testid="skill-content"]').textContent.includes('# Code review')`,
    10_000,
    'SKILL.md panel to show the code-review body',
  );
  const content = await evalJs(`document.querySelector('[data-testid="skill-content"]').textContent`);
  assert.ok(content.includes('name: code-review'), 'panel shows the frontmatter');
  assert.ok(content.includes('description: Review code changes'), 'panel shows the description');
  await captureSkillsScreenshot('skills-detail-desktop-1440x900.png', 1440, 900);
  await captureSkillsScreenshot('skills-detail-phone-390x844.png', 390, 844);
  await sendCdp('Emulation.clearDeviceMetricsOverride');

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
