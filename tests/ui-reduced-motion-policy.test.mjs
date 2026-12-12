import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

const css = read('apps/desktop/src/renderer/styles.css');
const rendererEntry = read('apps/desktop/src/renderer/main.tsx');

test('renderer stylesheet applies a global reduced-motion policy', () => {
  assert.match(css, /@media\\s*\\(prefers-reduced-motion:\\s*reduce\\)/);
  assert.match(css, /\\*,\\s*\\*::before,\\s*\\*::after\\s*\\{/);
  assert.match(css, /animation-delay:\\s*0ms\\s*!important/);
  assert.match(css, /animation-duration:\\s*0\\.01ms\\s*!important/);
  assert.match(css, /animation-iteration-count:\\s*1\\s*!important/);
  assert.match(css, /transition-delay:\\s*0ms\\s*!important/);
  assert.match(css, /transition-duration:\\s*0\\.01ms\\s*!important/);
  assert.match(css, /scroll-behavior:\\s*auto\\s*!important/);
});

test('the reduced-motion policy is loaded by the desktop renderer entry point', () => {
  assert.match(rendererEntry, /import\\s+['"]\\.\\/styles\\.css['"]/);
});
