import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sidebar = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/Sidebar.tsx'), 'utf8');
const locales = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];

test('sidebar navigation uses a named landmark and an explicit disclosure relationship', () => {
  assert.ok(sidebar.includes("<nav className=\"sidebar-nav\" aria-label={t('sidebar.navigation')}>"));
  assert.equal(sidebar.split('<nav ').length - 1, 1, 'Sidebar exposes exactly one navigation landmark');
  const buttonStart = sidebar.indexOf('data-testid="sidebar-nav-menu"');
  assert.notEqual(buttonStart, -1);
  const button = sidebar.slice(buttonStart, buttonStart + 450);
  assert.ok(button.includes('aria-expanded={navOpen}'));
  assert.ok(button.includes('aria-controls="sidebar-nav-dropdown"'));
  assert.ok(button.includes('aria-label={activeNavItem'));
  assert.ok(button.includes("t('sidebar.navMenuClose')") && button.includes("t('sidebar.navMenu')"));
  assert.ok(button.includes('activeNavItem.label'), 'accessible name includes the current destination when one exists');
  assert.ok(sidebar.includes('<div className="sidebar-nav-dropdown" id="sidebar-nav-dropdown"'));
  assert.ok(!sidebar.includes('aria-haspopup="menu"'), 'disclosure does not claim an ARIA menu widget');
  assert.ok(!sidebar.includes('role="menu"') && !sidebar.includes('role="menuitem"'));
  assert.ok(sidebar.includes("e.key === 'Escape'"), 'Escape continues to close the disclosure');
});

test('sidebar navigation landmark has a non-empty localized name in every supported locale', () => {
  for (const locale of locales) {
    const dictionary = JSON.parse(readFileSync(path.join(root, `apps/desktop/src/renderer/i18n/locales/${locale}.json`), 'utf8'));
    assert.equal(typeof dictionary['sidebar.navigation'], 'string', `${locale} is missing sidebar.navigation`);
    assert.ok(dictionary['sidebar.navigation'].trim().length > 0, `${locale} has an empty navigation label`);
  }
});
