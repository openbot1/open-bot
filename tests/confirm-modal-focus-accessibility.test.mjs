import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(
  path.join(root, 'apps/desktop/src/renderer/components/ConfirmModal.tsx'),
  'utf8',
);

test('ConfirmModal exposes a modal alertdialog with explicit title and description', () => {
  assert.ok(source.includes('role="alertdialog"'));
  assert.ok(source.includes('aria-modal="true"'));
  assert.match(source, /aria-labelledby=\{titleId\}/);
  assert.match(source, /aria-describedby=\{messageId\}/);
  assert.match(source, /<h2 id=\{titleId\}>\{title\}<\/h2>/);
  assert.match(source, /<p id=\{messageId\}[^>]*>\{message\}<\/p>/);
  assert.match(source, /<button ref=\{cancelRef\} type="button"/);
  assert.match(source, /<button\s+type="button"\s+className=\{danger/);
});

test('ConfirmModal moves focus inside, traps Tab, and restores the opener', () => {
  assert.match(source, /cancelRef\.current\?\.focus\(\)/);
  assert.match(source, /querySelectorAll<HTMLButtonElement>\('button:not\(\[disabled\]\)'\)/);
  assert.match(source, /e\.shiftKey && \(active === first \|\| !dialog\.contains\(active\)\)/);
  assert.match(source, /!e\.shiftKey && \(active === last \|\| !dialog\.contains\(active\)\)/);
  assert.match(source, /previouslyFocused\?\.isConnected/);
  assert.match(source, /previouslyFocused\.focus\(\)/);
  assert.match(source, /onCancelRef\.current\(\)/);
});
