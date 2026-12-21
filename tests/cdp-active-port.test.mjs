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
    'connected-apps-v067b-renderer.test.mjs',
    'github-pat-revalidate-e2e-v071.test.mjs',
    'mcp-marketplace-view-v067a-smoke.test.mjs',
    'mcp-marketplace-view-v068a-http-smoke.test.mjs',
    'settings-ui4-smoke.test.mjs',
    'skills-view-v066b-smoke.test.mjs',
    'threads-ui5-smoke.test.mjs',
    'automations-seed-samples-v074-renderer.test.mjs',
    'tasks-badge-marketplace-preview-v077-renderer.test.mjs',
    'vision-renderer-smoke.test.mjs',
    'bot-description-v077-renderer.test.mjs',
    'group-view-v073-renderer.test.mjs',
    'sidebar-collapse-v079-renderer.test.mjs',
  ]) {
    const source = fs.readFileSync(new URL('./' + pathName, import.meta.url), 'utf8');
    assert.match(source, /--remote-debugging-port=0/, pathName + ' must request an OS-assigned port');
    assert.match(source, /readDevToolsPort\(electronUserDataDir\)/, pathName + ' must discover the assigned port from its isolated profile');
    assert.doesNotMatch(source, /\bCDP_PORT\s*=/, pathName + ' must not reserve a PID-derived fixed port');
    assert.match(source, /--user-data-dir=\$\{electronUserDataDir\}/, pathName + ' must isolate Chromium profile metadata');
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

test('packaged Electron verifier retries transient Windows profile cleanup locks', () => {
  const source = fs.readFileSync(new URL('../scripts/ci/verify-packaged-electron.mjs', import.meta.url), 'utf8');
  assert.match(source, /rmSync\(userDataDir, \{ recursive: true, force: true, maxRetries: 8, retryDelay: 250 \}\)/);
});

test('Windows packaged Electron cleanup terminates the entire process tree', () => {
  const source = fs.readFileSync(new URL('../scripts/ci/verify-packaged-electron.mjs', import.meta.url), 'utf8');
  assert.ok(source.includes("execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F']"));
  assert.ok(source.includes('timeout: 10_000'));
  assert.ok(source.includes('windowsHide: true'));
});
