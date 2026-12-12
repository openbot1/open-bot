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
  assert.ok(!sidebar.includes('aria-haspopup="menu"'), 'disclosure button must not claim an unimplemented menu widget');
  assert.ok(!sidebar.includes('role="menu"'), 'navigation destinations are not an ARIA menu widget');
  assert.ok(!sidebar.includes('role="menuitem"'));
  assert.ok(sidebar.includes('<div className="sidebar-nav-dropdown" data-testid="sidebar-nav-dropdown">'));
  assert.ok(sidebar.includes("e.key === 'Escape'"), 'Escape closes the disclosure');
  assert.ok(sidebar.includes('const navMenuButtonRef = useRef<HTMLButtonElement>(null)'));
  assert.ok(sidebar.includes('ref={navMenuButtonRef}'));
  assert.ok(sidebar.includes('navMenuButtonRef.current?.focus()'), 'Escape returns focus to the disclosure trigger');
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
