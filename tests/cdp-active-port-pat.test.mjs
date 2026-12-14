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

test('CDP helper returns Chromium-assigned port only after a complete active-port file exists', async (t) => {
  const dir = await withProfile(t);
  assert.equal(await readDevToolsPort(dir), null, 'missing file is still being published');
  await writeFile(path.join(dir, activePortFile), '43127\n/devtools/browser/test-id\n', 'utf8');
  assert.equal(await readDevToolsPort(dir), 43127);
  await writeFile(path.join(dir, activePortFile), '43127\n', 'utf8');
  assert.equal(await readDevToolsPort(dir), null, 'partial file must be retried');
});

test('CDP helper rejects malformed ports and WebSocket paths', async (t) => {
  const dir = await withProfile(t, 'not-a-port\n/devtools/browser/test-id\n');
  await assert.rejects(readDevToolsPort(dir), /non-numeric port/);
  await writeFile(path.join(dir, activePortFile), '65536\n/devtools/browser/test-id\n', 'utf8');
  await assert.rejects(readDevToolsPort(dir), /invalid TCP port/);
  await writeFile(path.join(dir, activePortFile), '43127\n/not-a-browser-websocket\n', 'utf8');
  await assert.rejects(readDevToolsPort(dir), /invalid browser WebSocket path/);
});

test('GitHub PAT Electron smoke uses the Chromium-assigned port and isolated profile', () => {
  const source = readFileSync(path.join(repoRoot, 'tests/github-pat-revalidate-e2e-v071.test.mjs'), 'utf8');
  assert.match(source, /import \{ readDevToolsPort \} from '\.\/cdp-active-port\.mjs'/);
  assert.match(source, /--remote-debugging-port=0/);
  assert.match(source, /--user-data-dir=\$\{cdpUserDataDir\}/);
  assert.match(source, /readDevToolsPort\(cdpUserDataDir\)/);
  assert.match(source, /fs\.rmSync\(cdpUserDataDir, \{ recursive: true, force: true \}\)/);
  assert.doesNotMatch(source, /\bCDP_PORT\b|reserveCdpPort|getAvailableCdpPort/);
});
