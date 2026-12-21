import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(path.join(root, 'apps/desktop/src/renderer/styles.css'), 'utf8');

test('keyboard-operable renderer controls retain a visible theme-aware focus indicator', () => {
  assert.match(
    css,
    /button:focus-visible,\s*a\[href\]:focus-visible,\s*\[role="button"\]:focus-visible\s*\{[\s\S]*?outline:\s*2px solid var\(--accent\);[\s\S]*?outline-offset:\s*2px;/,
    'buttons, links and button-role controls must have an explicit accent focus ring',
  );
});