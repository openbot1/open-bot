import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/CallView.tsx'),
  'utf8',
);

test('last voice tool feedback is announced as a named polite status', () => {
  const start = SOURCE.indexOf('{lastTool && (');
  const end = SOURCE.indexOf("{t('voice.toolCalled'", start);
  assert.notEqual(start, -1, 'last tool feedback remains conditional on a tool result');
  assert.notEqual(end, -1, 'last tool feedback keeps its existing translated text');
  const block = SOURCE.slice(start, end);
  assert.ok(block.includes('data-testid="call-last-tool"'));
  assert.ok(block.includes('role="status"'));
  assert.ok(block.includes('aria-live="polite"'));
  assert.ok(block.includes('aria-atomic="true"'));
});

test('live transcript is not promoted to a live region by tool feedback', () => {
  const start = SOURCE.indexOf('<div className="call-transcript"');
  const end = SOURCE.indexOf('</div>', start);
  assert.notEqual(start, -1, 'transcript remains present');
  assert.notEqual(end, -1, 'transcript container remains closed');
  const block = SOURCE.slice(start, end);
  assert.equal(block.includes('aria-live='), false);
  assert.equal(block.includes('role="log"'), false);
});
