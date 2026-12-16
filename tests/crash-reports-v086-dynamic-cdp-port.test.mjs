import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../tests/crash-reports-v086-renderer.test.mjs', import.meta.url),
  'utf8',
);

test('Crash Reports Electron UI harness uses Chromium-assigned CDP port and isolated profile', () => {
  assert.match(source, /from '\.\/cdp-active-port\.mjs'/);
  assert.match(source, /readDevToolsPort\(cdpUserDataDir\)/);
  assert.match(source, /--remote-debugging-port=0/);
  assert.match(source, /--user-data-dir=\$\{cdpUserDataDir\}/);
  assert.match(source, /DevToolsActivePort/);
  assert.doesNotMatch(source, /CDP_PORT|process\.pid\s*%/);
});
