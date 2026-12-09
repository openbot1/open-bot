import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(
  path.join(root, 'apps/desktop/src/renderer/components/ChatView.tsx'),
  'utf8',
);

test('Chat image preview is a labelled modal dialog', () => {
  assert.ok(source.includes('role="dialog"'));
  assert.ok(source.includes('aria-modal="true"'));
  assert.match(source, /aria-labelledby=\{imagePreviewTitleId\}/);
  assert.match(source, /<span id=\{imagePreviewTitleId\}[^>]*>\{previewImage\.name\}<\/span>/);
});

test('Chat image preview supports Escape, contains keyboard focus and restores its opener', () => {
  assert.match(source, /imagePreviewCloseRef\.current\?\.focus\(\)/);
  assert.match(source, /event\.key === 'Escape'/);
  assert.match(source, /event\.key === 'Tab'/);
  assert.match(source, /setPreviewImage\(null\)/);
  assert.match(source, /previouslyFocused\?\.isConnected/);
  assert.match(source, /previouslyFocused\.focus\(\)/);
});
