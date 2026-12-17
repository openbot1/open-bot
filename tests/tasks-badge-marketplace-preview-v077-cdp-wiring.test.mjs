import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('./tasks-badge-marketplace-preview-v077-renderer.test.mjs', import.meta.url),
  'utf8',
);

test('badge/marketplace Electron harness uses Chromium-assigned CDP port and isolated profile', () => {
  assert.match(source, /--remote-debugging-port=0/);
  assert.match(source, /--user-data-dir=\$\{cdpUserDataDir\}/);
  assert.match(source, /readDevToolsPort\(cdpUserDataDir\)/);
  assert.match(source, /DevToolsActivePort/);
  assert.doesNotMatch(source, /CDP_PORT|reserveCdpPort|getAvailableCdpPort/);
});
