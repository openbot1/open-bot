import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIDEBAR = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/components/Sidebar.tsx'), 'utf8');
const APP = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/App.tsx'), 'utf8');
const CSS = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
const LOCALES = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];

// Keep this contract tied to the real sidebar callback and palette surface.
test('workspace sidebar exposes the existing command palette as a named Quick Find action', () => {
  assert.match(SIDEBAR, /data-testid="sidebar-quick-find"[\s\S]*?onClick=\{\(\) => onOpenQuickFind\?\.\(\)\}/);
  assert.match(SIDEBAR, /aria-label=\{t\('palette\.title'\)\}/);
  assert.match(SIDEBAR, /aria-keyshortcuts="Control\+K Meta\+K"/);
  assert.match(SIDEBAR, /<kbd>⌘K<\/kbd>[\s\S]*?<kbd>Ctrl\+K<\/kbd>/);
  assert.match(APP, /onOpenQuickFind=\{\(\) => setPaletteOpen\(true\)\}/);
  assert.match(APP, /\(e\.metaKey \|\| e\.ctrlKey\) && \(e\.key === 'k' \|\| e\.key === 'K'\)/);
});

// The collapsed rail retains a reachable icon-only action.
test('Quick Find remains a visible icon-only action in the collapsed sidebar', () => {
  assert.match(CSS, /\.workspace-quick-find:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/);
  assert.match(CSS, /\.workspace-sidebar\.collapsed \.workspace-quick-find\s*\{[^}]*justify-content:\s*center;[\s\S]*?width:\s*40px/);
  assert.match(CSS, /\.workspace-sidebar\.collapsed \.workspace-quick-find-label,[\s\S]*?\.workspace-sidebar\.collapsed \.workspace-quick-find-shortcut\s*\{\s*display:\s*none;/);
  for (const token of ['--text', '--text-dim', '--bg-chat', '--bg-panel', '--border', '--surface-muted', '--surface-hover', '--accent']) {
    assert.ok(CSS.includes('var(' + token + ')'), 'missing existing theme token ' + token);
  }
});

test('Quick Find uses the translated Command Palette title in all shipped locales', () => {
  for (const locale of LOCALES) {
    const dictionary = JSON.parse(readFileSync(path.join(REPO, 'apps/desktop/src/renderer/i18n/locales/' + locale + '.json'), 'utf8'));
    assert.equal(typeof dictionary['palette.title'], 'string', `${locale} is missing palette.title`);
    assert.ok(dictionary['palette.title'].trim().length > 0, `${locale} has an empty palette.title`);
  }
});
