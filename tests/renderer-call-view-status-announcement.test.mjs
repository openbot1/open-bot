import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(
  path.join(root, 'apps', 'desktop', 'src', 'renderer', 'components', 'CallView.tsx'),
  'utf8',
);

test('dedicated call status is announced politely and atomically', () => {
  const statusNode = source.match(/<span\\b(?=[^>]*data-testid="call-status")[^>]*>/)?.[0];
  assert.ok(statusNode, 'call status element remains present');
  assert.match(statusNode, /\\brole="status"/);
  assert.match(statusNode, /\\baria-live="polite"/);
  assert.match(statusNode, /\\baria-atomic="true"/);
});

test('the call transcript remains separate from the status announcement', () => {
  const transcriptNode = source.match(/<div\\b(?=[^>]*data-testid="call-transcript")[^>]*>/)?.[0];
  assert.ok(transcriptNode, 'call transcript element remains present');
  assert.doesNotMatch(transcriptNode, /\\baria-live=/);
});
