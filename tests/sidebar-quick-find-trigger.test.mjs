import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sidebar = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/Sidebar.tsx'), 'utf8');
const app = readFileSync(path.join(root, 'apps/desktop/src/renderer/App.tsx'), 'utf8');
const css = readFileSync(path.join(root, 'apps/desktop/src/renderer/styles.css'), 'utf8');
const locales = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];

test('sidebar exposes the existing Command Palette as an actionable, named Quick Find control', () => {
  assert.match(sidebar, /data-testid="sidebar-quick-find"[\s\S]*?onClick=\{\(\) => onOpenQuickFind\?\.\(\)\}/);
  assert.match(sidebar, /aria-label=\{t\('palette\.title'\)\}/);
  assert.match(sidebar, /aria-keyshortcuts="Control\+K Meta\+K"/);
  assert.match(sidebar, /<kbd>⌘K<\/kbd>[\s\S]*?<kbd>Ctrl\+K<\/kbd>/);
  assert.match(app, /onOpenQuickFind=\{\(\) => setPaletteOpen\(true\)\}/);
  assert.match(app, /\(e\.metaKey \|\| e\.ctrlKey\) && \(e\.key === 'k' \|\| e\.key === 'K'\)/);
});

test('collapsed sidebar keeps Quick Find reachable as an icon-only button with visible focus', () => {
  assert.match(css, /\.sidebar-quick-find:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/);
  assert.match(css, /\.sidebar\.collapsed \.sidebar-quick-find\s*\{[^}]*justify-content:\s*center;[\s\S]*?width:\s*40px/);
  assert.match(css, /\.sidebar\.collapsed \.sidebar-quick-find-label,[\s\S]*?\.sidebar\.collapsed \.sidebar-quick-find-shortcut\s*\{\s*display:\s*none;/);
});

test('Quick Find uses the translated Command Palette title in all supported locales', () => {
  for (const locale of locales) {
    const dictionary = JSON.parse(readFileSync(path.join(root, `apps/desktop/src/renderer/i18n/locales/${locale}.json`), 'utf8'));
    assert.equal(typeof dictionary['palette.title'], 'string', `${locale} is missing palette.title`);
    assert.ok(dictionary['palette.title'].trim().length > 0, `${locale} has an empty palette.title`);
  }
});
