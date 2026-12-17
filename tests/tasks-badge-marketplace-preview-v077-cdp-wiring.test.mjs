import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('./tasks-badge-marketplace-preview-v077-renderer.test.mjs', import.meta.url),
  'utf8',
);

test('badge/marketplace Electron harness uses Chromium-assigned CDP port and an isolated profile', () => {
  assert.match(source, /--remote-debugging-port=0/);
  assert.match(source, /--user-data-dir=\$\{USER_DATA_DIR\}/);
  assert.match(source, /const USER_DATA_DIR = path\.join\(tmpDir, 'electron-user-data'\)/);
  assert.match(source, /const DEVTOOLS_ACTIVE_PORT = path\.join\(USER_DATA_DIR, 'DevToolsActivePort'\)/);
  assert.match(source, /fs\.readFileSync\(DEVTOOLS_ACTIVE_PORT, 'utf8'\)/);
  assert.match(source, /Number\.isInteger\(port\).*port > 0.*port <= 65535/s);
  assert.match(source, /DevToolsActivePort/);
  assert.doesNotMatch(source, /CDP_PORT|reserveCdpPort|getAvailableCdpPort/);
});
