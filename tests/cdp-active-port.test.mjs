import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readDevToolsPort } from './cdp-active-port.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const activePortFile = 'DevToolsActivePort';

async function withProfile(t, contents) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'open-bot-cdp-port-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  if (contents !== undefined) await writeFile(path.join(dir, activePortFile), contents, 'utf8');
  return dir;
}

test('CDP helper waits for a complete Chromium active-port file', async (t) => {
  const dir = await withProfile(t);
  assert.equal(await readDevToolsPort(dir), null);
  await writeFile(path.join(dir, activePortFile), '43127\n/devtools/browser/test-id\n', 'utf8');
  assert.equal(await readDevToolsPort(dir), 43127);
  await writeFile(path.join(dir, activePortFile), '43127\n', 'utf8');
  assert.equal(await readDevToolsPort(dir), null, 'partial file must be retried');
});

test('CDP helper rejects malformed port values and non-browser WebSocket paths', async (t) => {
  const dir = await withProfile(t, 'not-a-port\n/devtools/browser/test-id\n');
  await assert.rejects(readDevToolsPort(dir), /non-numeric port/);
  await writeFile(path.join(dir, activePortFile), '65536\n/devtools/browser/test-id\n', 'utf8');
  await assert.rejects(readDevToolsPort(dir), /invalid TCP port/);
  await writeFile(path.join(dir, activePortFile), '43127\n/not-a-browser-websocket\n', 'utf8');
  await assert.rejects(readDevToolsPort(dir), /invalid browser WebSocket path/);
});

test('MediaKeysSection renderer smoke uses an isolated Chromium-assigned CDP port', () => {
  const source = readFileSync(path.join(repoRoot, 'tests/media-keys-v095d2-renderer.test.mjs'), 'utf8');
  assert.ok(source.includes("import { readDevToolsPort } from './cdp-active-port.mjs'"));
  assert.ok(source.includes("'--remote-debugging-port=0'"));
  assert.ok(source.includes("'--user-data-dir=' + cdpUserDataDir"));
  assert.ok(source.includes("readDevToolsPort(cdpUserDataDir)"));
  assert.equal(source.includes('CDP_PORT'), false);
  assert.equal(source.includes('process.pid % 200'), false);
});

test('ComputersView renderer smoke uses an isolated Chromium-assigned CDP port', () => {
  const source = readFileSync(path.join(repoRoot, 'tests/computers-v090c-renderer.test.mjs'), 'utf8');
  assert.match(source, /import \{ readDevToolsPort \} from '\.\/cdp-active-port\.mjs'/);
  assert.match(source, /--remote-debugging-port=0/);
  assert.match(source, /['"]--user-data-dir=['"]\s*\+\s*cdpUserDataDir/);
  assert.match(source, /readDevToolsPort\(cdpUserDataDir\)/);
  assert.match(source, /childStderr/);
  assert.doesNotMatch(source, /\bCDP_PORT\b|process\.pid % 200/);
});

test('Model Picker renderer smoke uses an isolated Chromium-assigned CDP port', () => {
  const source = readFileSync(path.join(repoRoot, 'tests/model-picker-v090b-renderer.test.mjs'), 'utf8');
  assert.match(source, /import \{ readDevToolsPort \} from '\.\/cdp-active-port\.mjs'/);
  assert.match(source, /--remote-debugging-port=0/);
  assert.match(source, /['"]--user-data-dir=['"]\s*\+\s*cdpUserDataDir/);
  assert.match(source, /readDevToolsPort\(cdpUserDataDir\)/);
  assert.match(source, /childStderr/);
  assert.match(source, /signalHarnessProcessTree/);
  assert.doesNotMatch(source, /\bCDP_PORT\b|process\.pid % 200/);
});
