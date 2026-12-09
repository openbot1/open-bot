import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(
  path.join(here, '../apps/desktop/src/renderer/components/Sidebar.tsx'),
  'utf8',
);

test('Sidebar navigation menu exposes menu semantics and a controlled trigger', () => {
  assert.match(source, /data-testid="sidebar-nav-menu"[\\s\\S]*?aria-haspopup="menu"/);
  assert.match(source, /aria-controls="sidebar-nav-dropdown"/);
  assert.match(source, /id="sidebar-nav-dropdown"[\\s\\S]*?role="menu"/);
  assert.match(source, /role="menuitem"/);
  assert.match(source, /tabIndex=\{-1\}/);
});

test('Sidebar navigation menu supports arrow, Home, End, Escape and Tab behavior', () => {
  assert.match(source, /case 'ArrowDown'/);
  assert.match(source, /case 'ArrowUp'/);
  assert.match(source, /case 'Home'/);
  assert.match(source, /case 'End'/);
  assert.match(source, /e\.key === 'Escape'/);
  assert.match(source, /e\.key === 'Tab'/);
  assert.match(source, /navMenuButtonRef\.current\?\.focus\(\)/);
  assert.match(source, /querySelector<HTMLButtonElement>\('\[role="menuitem"\]'\)\?\.focus\(\)/);
});
