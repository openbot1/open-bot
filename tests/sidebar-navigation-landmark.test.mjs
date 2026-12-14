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
  assert.match(sidebar, /data-testid="sidebar-nav-menu"[\s\S]*?aria-expanded=\{navOpen\}/);
  assert.match(sidebar, /className="sidebar-nav-dropdown" data-testid="sidebar-nav-dropdown"/);
  assert.match(sidebar, /type="button"\s+className="btn secondary"\s+data-nav-key=\{item\.key\}/);
  assert.doesNotMatch(sidebar, /role="menu(?:item)?"/);
  assert.doesNotMatch(sidebar, /aria-haspopup="menu"/);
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
