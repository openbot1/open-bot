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


test('Electron CDP smokes use isolated profiles and OS-assigned ports', () => {
  for (const name of [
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
  ]) {
    const source = fs.readFileSync(new URL('./' + name, import.meta.url), 'utf8');
    assert.match(source, /--remote-debugging-port=0/, name + ' must request an OS-assigned port');
    assert.match(source, /readDevToolsPort\(electronUserDataDir\)/, name + ' must discover its port from the isolated profile');
    assert.match(source, /--user-data-dir=\$\{electronUserDataDir\}/, name + ' must isolate Chromium profile metadata');
    assert.doesNotMatch(source, /\bCDP_PORT\s*=/, name + ' must not derive a fixed port from process.pid');
  }
});

test('dual-app UI verification smoke assigns a separate CDP port to each profile', () => {
  const source = fs.readFileSync(new URL('./ui-13-verify-smoke.test.mjs', import.meta.url), 'utf8');
  assert.match(source, /--remote-debugging-port=0/);
  assert.match(source, /readDevToolsPort\(this\.cdpUserDataDir\)/);
  assert.match(source, /--user-data-dir=\$\{this\.cdpUserDataDir\}/);
  assert.doesNotMatch(source, /this\.cdpPort = 9500/);
});
