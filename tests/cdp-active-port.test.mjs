import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { readDevToolsPort } from './cdp-active-port.mjs';

test('CDP helper returns null until Chromium publishes DevToolsActivePort', async (t) => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-cdp-active-port-'));
  t.after(() => fs.rmSync(userDataDir, { recursive: true, force: true }));
  assert.equal(await readDevToolsPort(userDataDir), null);
});

test('CDP helper reads the OS-assigned port from a complete active-port record', async (t) => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-cdp-active-port-'));
  t.after(() => fs.rmSync(userDataDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(userDataDir, 'DevToolsActivePort'),
    '43123\n/devtools/browser/9d7a7f2d-9a2b-4b96-97aa-50f20fc50001\n', 'utf8');
  assert.equal(await readDevToolsPort(userDataDir), 43123);
});

test('CDP helper rejects malformed or out-of-range active-port records', async (t) => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-cdp-active-port-'));
  t.after(() => fs.rmSync(userDataDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(userDataDir, 'DevToolsActivePort'), '70000\n/devtools/browser/test\n', 'utf8');
  await assert.rejects(readDevToolsPort(userDataDir), /invalid TCP port/);
  fs.writeFileSync(path.join(userDataDir, 'DevToolsActivePort'), 'not-a-port\n/devtools/browser/test\n', 'utf8');
  await assert.rejects(readDevToolsPort(userDataDir), /non-numeric port/);
  fs.writeFileSync(path.join(userDataDir, 'DevToolsActivePort'), '43123\n/not-a-browser-endpoint\n', 'utf8');
  await assert.rejects(readDevToolsPort(userDataDir), /invalid browser WebSocket path/);
});

test('Electron smoke harnesses use per-profile OS-assigned CDP ports', () => {
  for (const pathName of [
    'automations-runs-changed-smoke-v066.test.mjs',
    'confirm-modal-automations-smoke.test.mjs',
    'connected-apps-v067b-smoke.test.mjs',
    'github-pat-revalidate-e2e-v071.test.mjs',
    'mcp-marketplace-view-v067a-smoke.test.mjs',
    'mcp-marketplace-view-v068a-http-smoke.test.mjs',
    'settings-ui4-smoke.test.mjs',
    'skills-view-v066b-smoke.test.mjs',
    'threads-ui5-smoke.test.mjs',
    'vision-renderer-smoke.test.mjs',
    'group-view-v073-renderer.test.mjs',
    'sidebar-collapse-v079-renderer.test.mjs',
    'tts-v081-renderer.test.mjs',
    'memory-ui-v095d4.test.mjs',
    'plan-diff-v079-renderer.test.mjs',
    'tts-voice-v082-renderer.test.mjs',
    'tts-stop-v083-renderer.test.mjs',
    'computers-v090c-renderer.test.mjs',
    'group-status-v079-renderer.test.mjs',
    'team-portable-v080-renderer.test.mjs',
    'template-plugin-modal-v070.test.mjs',
    'notifications-v087c-renderer.test.mjs',
    'bot-description-v077-renderer.test.mjs',
    'canvas-view-v086c-renderer.test.mjs',
    'vault-confirm-l5-click.test.mjs',
    'ui-markdown-stop-smoke-v059.test.mjs',
    'connected-apps-v067b-renderer.test.mjs',
    'plugin-marketplace-ui-v094a.test.mjs',
    'settings-loading-v069c-renderer.test.mjs',
    'group-view-attachments-v094-renderer.test.mjs',
    'settings-loading-v068c-renderer.test.mjs',
    'automations-seed-samples-v074-renderer.test.mjs',
    'mcp-marketplace-view-v068c-renderer.test.mjs',
    'model-picker-v090b-renderer.test.mjs',
    'automations-composio-v083-renderer.test.mjs',
  ]) {
    const source = fs.readFileSync(new URL('./' + pathName, import.meta.url), 'utf8');
    assert.match(source, /--remote-debugging-port=0/, pathName + ' must request an OS-assigned port');
    assert.match(source, /readDevToolsPort\(electronUserDataDir\)/, pathName + ' must discover the assigned port from its isolated profile');
    assert.doesNotMatch(source, /\bCDP_PORT\s*=/, pathName + ' must not reserve a PID-derived fixed port');
    assert.match(source, /--user-data-dir=\$\{electronUserDataDir\}/, pathName + ' must isolate Chromium profile metadata');
  }
});



test('specialized Electron harnesses keep their own OS-assigned CDP profile', () => {
  const cases = [
    ['ui-13-smoke.test.mjs', /readDevToolsPort\(cdpUserDataDir\)/, /--user-data-dir=\$\{cdpUserDataDir\}/],
    ['ui-13-verify-smoke.test.mjs', /readDevToolsPort\(this\.cdpUserDataDir\)/, /--user-data-dir=\$\{this\.cdpUserDataDir\}/],
    ['ui-planning-v096-renderer.test.mjs', /readDevToolsPort\(CDP_USER_DATA_DIR\)/, /--user-data-dir=\$\{CDP_USER_DATA_DIR\}/],
    ['media-keys-v095d2-renderer.test.mjs', /readDevToolsPort\(cdpUserDataDir\)/, /--user-data-dir=\$\{cdpUserDataDir\}/],
    ['crash-reports-v086-renderer.test.mjs', /readDevToolsPort\(cdpUserDataDir\)/, /--user-data-dir=\$\{cdpUserDataDir\}/],
    ['tasks-badge-marketplace-preview-v077-renderer.test.mjs', /readDevToolsPort\(cdpUserDataDir\)/, /--user-data-dir=\$\{cdpUserDataDir\}/],
  ];
  for (const [pathName, portReader, profileArg] of cases) {
    const source = fs.readFileSync(new URL('./' + pathName, import.meta.url), 'utf8');
    assert.match(source, /--remote-debugging-port=0/, pathName + ' must request an OS-assigned port');
    assert.match(source, portReader, pathName + ' must read its own DevToolsActivePort');
    assert.match(source, profileArg, pathName + ' must pass the isolated user-data profile');
    assert.doesNotMatch(source, /\bCDP_PORT\s*=.*process\.pid/, pathName + ' must not derive a fixed port from the PID');
  }
});

test('standalone EventLog Electron smoke scripts use OS-assigned ports in isolated profiles', () => {
  for (const pathName of [
    '../scripts/smoke-eventlog-v092b.mjs',
    '../scripts/smoke-eventlog-v093b.mjs',
  ]) {
    const source = fs.readFileSync(new URL(pathName, import.meta.url), 'utf8');
    assert.match(source, /--remote-debugging-port=0/, pathName + ' must request an OS-assigned port');
    assert.match(source, /readDevToolsPort\(USER_DATA\)/, pathName + ' must discover the OS-assigned port from its temporary profile');
    assert.match(source, /--user-data-dir=\$\{USER_DATA\}/, pathName + ' must keep the smoke data isolated');
    assert.doesNotMatch(source, /\bDEBUG_PORT\s*=.*process\.pid/, pathName + ' must not derive the port from the PID');
  }
});

test('MCP marketplace smoke harnesses seed registry in the isolated Electron userData profile', () => {
  for (const pathName of [
    'mcp-marketplace-view-v067a-smoke.test.mjs',
    'mcp-marketplace-view-v068a-http-smoke.test.mjs',
  ]) {
    const source = fs.readFileSync(new URL('./' + pathName, import.meta.url), 'utf8');
    assert.match(
      source,
      /path\.join\(electronUserDataDir, ['"]marketplace['"]\)/,
      pathName + ' must seed its registry under the isolated Electron userData path',
    );
  }
});
