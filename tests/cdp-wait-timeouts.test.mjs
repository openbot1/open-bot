import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./chat-workbench-populated-renderer-v1.test.mjs', import.meta.url), 'utf8');

test('populated ChatView Electron startup gives CDP Page.enable a bounded load-tolerant deadline', () => {
  assert.ok(source.includes("await cdpCall('Page.enable', {}, 30_000);"));
  assert.doesNotMatch(source, /await cdpCall\('Page\.enable', \{\}, 5_000\)/);
  assert.ok(source.includes('const { evalJsStrict, waitFor, cdpCall } = cdp;'));
  assert.ok(source.includes('await attachWs(pageUrl);'));
  assert.ok(source.includes("cdp.send('Runtime.enable')"));
});
