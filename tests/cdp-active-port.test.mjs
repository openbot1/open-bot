import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readDevToolsPort } from './cdp-active-port.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function withProfile(t, contents) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'open-bot-cdp-active-port-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  if (contents !== undefined) await writeFile(path.join(dir, 'DevToolsActivePort'), contents, 'utf8');
  return dir;
}

test('CDP helper waits for Chromium to publish a complete active-port file', async (t) => {
  const dir = await withProfile(t);
  assert.equal(readDevToolsPort(dir), null);
  await writeFile(path.join(dir, 'DevToolsActivePort'), '43127\n/devtools/browser/test-id\n', 'utf8');
  assert.equal(readDevToolsPort(dir), 43127);
  await writeFile(path.join(dir, 'DevToolsActivePort'), '43127\n', 'utf8');
  assert.equal(readDevToolsPort(dir), null, 'partial file is retried');
});

test('CDP helper treats missing or transiently locked files as retryable', async (t) => {
  const dir = await withProfile(t);
  for (const code of ['ENOENT', 'EBUSY']) {
    const error = Object.assign(new Error(code), { code });
    assert.equal(readDevToolsPort(dir, () => { throw error; }), null);
  }
});

test('CDP helper recovers the assigned loopback endpoint from Electron stderr when ActivePort is absent or partial', async (t) => {
  const dir = await withProfile(t);
  const output = '[electron] DevTools listening on ws://127.0.0.1:43127/devtools/browser/test-id';
  assert.equal(readDevToolsPort(dir, undefined, output), 43127, 'missing ActivePort can use the child-owned loopback endpoint');
  await writeFile(path.join(dir, 'DevToolsActivePort'), '43127' + String.fromCharCode(10), 'utf8');
  assert.equal(readDevToolsPort(dir, undefined, output), 43127, 'a partial ActivePort remains retryable while the child endpoint is live');

  for (const invalidOutput of [
    'DevTools listening on ws://localhost:43127/devtools/browser/test-id',
    'DevTools listening on ws://0.0.0.0:43127/devtools/browser/test-id',
    'DevTools listening on http://127.0.0.1:43127/devtools/browser/test-id',
    'DevTools listening on ws://127.0.0.1:0/devtools/browser/test-id',
    'DevTools listening on ws://127.0.0.1:65536/devtools/browser/test-id',
  ]) {
    assert.equal(readDevToolsPort(dir, () => { const error = Object.assign(new Error('missing'), { code: 'ENOENT' }); throw error; }, invalidOutput), null);
  }
});

test('Connected Apps renderer smoke uses the child-owned loopback endpoint fallback without skipping page discovery', () => {
  const source = readFileSync(path.join(repoRoot, 'tests/connected-apps-v067b-renderer.test.mjs'), 'utf8');
  assert.ok(source.includes('readDevToolsPort(cdpUserDataDir, undefined, childStderr)'));
  assert.ok(source.includes("target.type === 'page' && target.url.includes('harness.html')"));
  assert.match(source, /typeof window[.]__mountConnectedApps === .*function/, 'smoke probes the Connected Apps mount function');
});

test('CDP helper retries partial files but fails closed on permanent IO errors and malformed contents', async (t) => {
  const dir = await withProfile(t);
  const denied = Object.assign(new Error('permission denied'), { code: 'EACCES' });
  assert.throws(() => readDevToolsPort(dir, () => { throw denied; }), (error) => error === denied);
  for (const partial of ['', '43127\n']) {
    assert.equal(readDevToolsPort(dir, () => partial), null, 'a file still being written is retryable');
  }
  for (const raw of ['not-a-port\n/devtools/browser/id', '43127\n/not-browser', '0\n/devtools/browser/id', '65536\n/devtools/browser/id']) {
    assert.throws(() => readDevToolsPort(dir, () => raw), /invalid|non-numeric/i);
  }
});

test('PAT GitHub E2E uses an isolated Chromium-assigned CDP endpoint', () => {
  const source = readFileSync(path.join(repoRoot, 'tests/github-pat-revalidate-e2e-v071.test.mjs'), 'utf8');
  assert.ok(source.includes("import { readDevToolsPort } from './cdp-active-port.mjs'"));
  assert.ok(source.includes("'--remote-debugging-port=0'"));
  assert.ok(source.includes("'--user-data-dir=' + cdpUserDataDir"));
  assert.ok(source.includes('readDevToolsPort(cdpUserDataDir)'));
  assert.ok(source.includes('childStderr'));
  assert.ok(source.includes('signalAppProcessTree'));
  assert.ok(source.includes("const mockServer = http.createServer"), 'the PAT E2E starts a local fake GitHub API server');
  assert.ok(source.includes("OPENBOT_GITHUB_API_BASE: \`http://127.0.0.1:\${mockPort}\`"), 'the Electron profile is configured to use only the isolated local GitHub mock');
  assert.equal(source.includes('CDP_PORT'), false);
  assert.equal(source.includes('process.pid % 300'), false);
});

test('BotDescription renderer E2E uses an isolated Chromium-assigned CDP endpoint and captures launch diagnostics', () => {
  const source = readFileSync(path.join(repoRoot, 'tests/bot-description-v077-renderer.test.mjs'), 'utf8');
  assert.ok(source.includes("import { readDevToolsPort } from './cdp-active-port.mjs'"));
  assert.ok(source.includes("'--remote-debugging-port=0'"));
  assert.ok(source.includes("'--user-data-dir=' + cdpUserDataDir"));
  assert.ok(source.includes('readDevToolsPort(cdpUserDataDir)'));
  assert.ok(source.includes('childStderr'));
  assert.ok(source.includes('signalAppProcessTree'));
  assert.equal(source.includes('CDP_PORT'), false);
  assert.equal(source.includes('process.pid % 200'), false);
});

test('Tasks and Marketplace renderer E2E uses an isolated Chromium-assigned CDP endpoint and captures launch diagnostics', () => {
  const source = readFileSync(path.join(repoRoot, 'tests/tasks-badge-marketplace-preview-v077-renderer.test.mjs'), 'utf8');
  assert.ok(source.includes("import { readDevToolsPort } from './cdp-active-port.mjs'"));
  assert.ok(source.includes("'--remote-debugging-port=0'"));
  assert.ok(source.includes("'--user-data-dir=' + cdpUserDataDir"));
  assert.ok(source.includes('readDevToolsPort(cdpUserDataDir)'));
  assert.ok(source.includes('childStderr'));
  assert.ok(source.includes('signalAppProcessTree'));
  assert.equal(source.includes('CDP_PORT'), false);
  assert.equal(source.includes('process.pid % 200'), false);
});

test('Computers renderer E2E uses an isolated Chromium-assigned CDP endpoint and captures launch diagnostics', () => {
  const source = readFileSync(new URL('./computers-v090c-renderer.test.mjs', import.meta.url), 'utf8');
  assert.ok(source.includes("import { readDevToolsPort } from './cdp-active-port.mjs'")); 
  assert.ok(source.includes("'--remote-debugging-port=0'")); 
  assert.ok(source.includes("'--user-data-dir=' + cdpUserDataDir")); 
  assert.ok(source.includes('readDevToolsPort(cdpUserDataDir)')); 
  assert.ok(source.includes('childStderr')); 
  assert.ok(source.includes('signalAppProcessTree')); 
  assert.equal(source.includes('CDP_PORT'), false); 
  assert.equal(source.includes('process.pid % 200'), false);
});

test('MCP Marketplace renderer smoke uses an isolated Chromium-assigned CDP endpoint and bounded process cleanup', () => {
  const source = readFileSync(path.join(repoRoot, 'tests/mcp-marketplace-view-v067a-smoke.test.mjs'), 'utf8');
  const declarationIndex = source.indexOf("const xdgDir = fs.mkdtempSync(");
  const profileIndex = source.indexOf("const cdpUserDataDir = path.join(xdgDir, 'electron-cdp-profile')");
  assert.ok(declarationIndex >= 0 && profileIndex > declarationIndex, 'XDG temp directory must be initialized before the CDP profile path');
  assert.ok(source.includes("import { readDevToolsPort } from './cdp-active-port.mjs'"));
  assert.ok(source.includes("'--remote-debugging-port=0'"));
  assert.ok(source.includes("'--user-data-dir=' + cdpUserDataDir"));
  assert.ok(source.includes('readDevToolsPort(cdpUserDataDir)'));
  assert.ok(source.includes('childStderr'));
  assert.ok(source.includes('signalAppProcessTree'));
  assert.equal(source.includes('CDP_PORT'), false);
  assert.equal(source.includes('process.pid % 300'), false);
});
test('Crash Reports renderer E2E uses an isolated Chromium-assigned CDP endpoint and bounded process cleanup', () => {
  const source = readFileSync(path.join(repoRoot, 'tests/crash-reports-v086-renderer.test.mjs'), 'utf8');
  assert.ok(source.includes("import { readDevToolsPort } from './cdp-active-port.mjs'"));
  assert.ok(source.includes("'--remote-debugging-port=0'"));
  assert.ok(source.includes("'--user-data-dir=' + cdpUserDataDir"));
  assert.ok(source.includes('readDevToolsPort(cdpUserDataDir, undefined, childStderr)'));
  assert.ok(source.includes('childStderr'));
  assert.ok(source.includes('signalHarnessProcessTree'));
  assert.equal(source.includes('CDP_PORT'), false);
  assert.equal(source.includes('process.pid % 200'), false);
});

test('Model Picker renderer E2E uses an isolated Chromium-assigned CDP endpoint and bounded process cleanup', () => {
  const source = readFileSync(path.join(repoRoot, 'tests/model-picker-v090b-renderer.test.mjs'), 'utf8');
  assert.ok(source.includes("import { readDevToolsPort } from './cdp-active-port.mjs'"));
  assert.ok(source.includes("'--remote-debugging-port=0'"));
  assert.ok(source.includes("'--user-data-dir=' + cdpUserDataDir"));
  assert.ok(source.includes('readDevToolsPort(cdpUserDataDir, undefined, childStderr)'));
  assert.ok(source.includes('childStderr'));
  assert.ok(source.includes('signalModelPickerProcessTree'));
  assert.ok(source.includes('waitForProcessGroupExit'));
  assert.equal(source.includes('CDP_PORT'), false);
  assert.equal(source.includes('process.pid % 200'), false);
});
