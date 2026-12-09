import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(
  path.join(root, 'apps/desktop/src/renderer/components/CommandPalette.tsx'),
  'utf8',
);

test('CommandPalette exposes a modal dialog to assistive technology', () => {
  assert.match(source, /role="dialog"/);
  assert.match(source, /aria-modal="true"/);
  assert.match(source, /aria-label=\{t\('palette\.title'\)\}/);
});

test('CommandPalette focuses search and restores the element that opened it', () => {
  assert.match(source, /inputRef\.current\?\.focus\(\)/);
  assert.match(source, /document\.activeElement instanceof HTMLElement/);
  assert.match(source, /previouslyFocusedRef\.current = document\.activeElement/);
  assert.match(source, /previouslyFocused\?\.isConnected/);
  assert.match(source, /previouslyFocused\.focus\(\)/);
  assert.match(source, /removeEventListener\('keydown', onKeyDown, true\)/);
});

test('CommandPalette contains forward and reverse Tab navigation', () => {
  assert.match(source, /querySelectorAll<HTMLElement>\('input:not\(\[disabled\]\), button:not\(\[disabled\]\)'\)/);
  assert.match(source, /event\.shiftKey && \(active === first \|\| !dialog\.contains\(active\)\)/);
  assert.match(source, /!event\.shiftKey && \(active === last \|\| !dialog\.contains\(active\)\)/);
  assert.match(source, /event\.preventDefault\(\);\s*last\.focus\(\)/);
  assert.match(source, /event\.preventDefault\(\);\s*first\.focus\(\)/);
});
