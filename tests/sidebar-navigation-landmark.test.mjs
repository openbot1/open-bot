import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sidebar = readFileSync(
  path.join(root, 'apps/desktop/src/renderer/components/Sidebar.tsx'),
  'utf8',
);
const localeCodes = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];

test('sidebar destination menu is exposed as one named navigation landmark', () => {
  const landmark = /<nav className="sidebar-nav" aria-label=\{t\('sidebar\.navigation'\)\}>/;
  assert.match(sidebar, landmark);
  assert.equal((sidebar.match(/<nav\b/g) ?? []).length, 1, 'Sidebar exposes one navigation landmark');
  assert.ok(sidebar.includes('data-testid="sidebar-nav-menu"'));
  assert.ok(sidebar.includes('aria-expanded={navOpen}'));
  assert.ok(sidebar.includes('aria-controls="sidebar-nav-dropdown"'), 'disclosure trigger references its panel');
  assert.ok(sidebar.includes('id="sidebar-nav-dropdown"'), 'disclosure panel has the controlled ID');
  assert.ok(!sidebar.includes('aria-haspopup="menu"'), 'disclosure button must not claim an unimplemented menu widget');
  assert.ok(!sidebar.includes('role="menu"'), 'navigation destinations are not an ARIA menu widget');
  assert.ok(!sidebar.includes('role="menuitem"'));
  assert.ok(sidebar.includes('<div className="sidebar-nav-dropdown" data-testid="sidebar-nav-dropdown">'));
  assert.ok(sidebar.includes("e.key === 'Escape'"), 'Escape closes the disclosure');
  assert.ok(sidebar.includes('const navMenuButtonRef = useRef<HTMLButtonElement>(null)'));
  assert.ok(sidebar.includes('const navMenuDropdownRef = useRef<HTMLDivElement>(null)'));
  assert.ok(sidebar.includes('ref={navMenuButtonRef}'));
  assert.ok(sidebar.includes('ref={navMenuDropdownRef}'));
  assert.ok(sidebar.includes('navMenuButtonRef.current?.focus()'), 'closing a focused disclosure restores focus to the trigger');
  assert.ok(sidebar.includes('navMenuDropdownRef.current?.contains(activeElement)'), 'outside click restores focus only when focus was inside the closing disclosure');
  assert.ok(sidebar.includes('sidebar-nav-overlay" onClick={() => closeNavMenu()}'));
  assert.ok(sidebar.includes('closeNavMenu();\n                  item.onOpen();'), 'selecting a destination closes and restores focus before changing views');
  assert.ok(sidebar.includes('if (navOpen) closeNavMenu(true)'), 'Escape closes and restores focus');
  assert.match(sidebar, /<nav className="sidebar-nav" aria-label=\{t\('sidebar\.navigation'\)\}>[\s\S]*?<\/nav>/);
});

test('sidebar navigation landmark has a non-empty name in every supported renderer locale', () => {
  for (const locale of localeCodes) {
    const dictionary = JSON.parse(readFileSync(
      path.join(root, `apps/desktop/src/renderer/i18n/locales/${locale}.json`),
      'utf8',
    ));
    assert.equal(typeof dictionary['sidebar.navigation'], 'string', `${locale} label must exist`);
    assert.ok(dictionary['sidebar.navigation'].trim().length > 0, `${locale} label must not be empty`);
  }
});
