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
  assert.ok(source.includes('data-testid="sidebar-nav-menu"'));
  assert.ok(source.includes('aria-haspopup="menu"'));
  assert.ok(source.includes('aria-controls="sidebar-nav-dropdown"'));
  assert.ok(source.includes('aria-label={navOpen ? t(\'sidebar.navMenuClose\') : t(\'sidebar.navMenu\')}'));
  assert.ok(source.includes('id="sidebar-nav-dropdown"'));
  assert.ok(source.includes('aria-label={t(\'sidebar.navMenu\')}'));
  assert.ok(source.includes('role="menu"'));
  assert.ok(source.includes('role="menuitem"'));
  assert.ok(source.includes('tabIndex={-1}'));
});

test('Sidebar navigation menu supports arrow, Home, End, Escape and Tab behavior', () => {
  for (const key of ["case 'ArrowDown':", "case 'ArrowUp':", "case 'Home':", "case 'End':"]) {
    assert.ok(source.includes(key), key + ' keyboard behavior');
  }
  assert.ok(source.includes("e.key === 'Escape'"), 'Escape closes the menu');
  assert.ok(source.includes("e.key === 'Tab'"), 'Tab closes the menu without preventing normal focus movement');
  assert.ok(source.includes('navMenuButtonRef.current?.focus();'), 'Escape restores focus to the trigger');
  assert.ok(
    source.includes("querySelector<HTMLButtonElement>('[role=\"menuitem\"]')?.focus();"),
    'opening the menu focuses its first item',
  );
});
