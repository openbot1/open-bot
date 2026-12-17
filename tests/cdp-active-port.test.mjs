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
