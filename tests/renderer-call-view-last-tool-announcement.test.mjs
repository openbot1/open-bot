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
  const node = SOURCE.match(/<p\\b(?=[^>]*data-testid="call-last-tool")[^>]*>/)?.[0];
  assert.ok(node, 'last tool feedback remains present');
  assert.match(node, /\\brole="status"/);
  assert.match(node, /\\baria-live="polite"/);
  assert.match(node, /\\baria-atomic="true"/);
  assert.match(SOURCE, /data-testid="call-last-tool"[\\s\\S]*?t\\('voice\\.toolCalled', \\{ name: lastTool \\}\\)/);
});

test('live transcript is not promoted to a live region by tool feedback', () => {
  const node = SOURCE.match(/<div\\b(?=[^>]*data-testid="call-transcript")[^>]*>/)?.[0];
  assert.ok(node, 'transcript remains present');
  assert.doesNotMatch(node, /\\brole="log"|\\baria-live=/);
});
