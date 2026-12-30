import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const renderer = readFileSync(new URL('../apps/desktop/src/renderer/App.tsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../apps/desktop/src/renderer/styles.css', import.meta.url), 'utf8');
const locales = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];

test('desktop skip link precedes the persistent sidebar and targets the primary route workspace', () => {
  const root = renderer.indexOf('<div className="app app-shell" data-testid="app-shell">');
  const link = renderer.indexOf('<a className="skip-link" href="#main-content">');
  const sidebar = renderer.indexOf('<Sidebar');
  const target = renderer.indexOf('<div id="main-content" tabIndex={-1}');
  assert.ok(root >= 0 && root < link && link < sidebar, 'skip link is the first keyboard destination before navigation');
  assert.ok(target > sidebar, 'skip target is the primary route workspace after navigation');
  assert.equal((renderer.match(/href="#main-content"/g) ?? []).length, 1);
  assert.equal((renderer.match(/id="main-content"/g) ?? []).length, 1);
  assert.match(renderer, /<a className="skip-link" href="#main-content">\{t\('app\.skipToMain'\)\}<\/a>/);
  assert.match(renderer, /<div id="main-content" tabIndex=\{-1\} style=\{\{ flex: 1, display: 'flex', minWidth: 0, minHeight: 0 \}\}>/);
});

test('skip link is visually hidden until keyboard focus and follows Obsidian/Paper theme tokens', () => {
  assert.match(styles, /\.skip-link\s*\{[^}]*position:\s*fixed[^}]*top:\s*-56px/);
  assert.match(styles, /\.skip-link:focus-visible\s*\{[^}]*top:\s*12px/);
  assert.match(styles, /\.skip-link:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/);
  assert.match(styles, /\.skip-link\s*\{[^}]*background:\s*var\(--bg-panel\)/);
  assert.match(styles, /\.skip-link\s*\{[^}]*color:\s*var\(--text\)/);
  assert.match(styles, /#main-content:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/);
});

test('skip link has a non-empty localized name in every shipped desktop renderer locale', () => {
  const labels = [];
  for (const locale of locales) {
    const dictionary = JSON.parse(readFileSync(
      new URL('../apps/desktop/src/renderer/i18n/locales/' + locale + '.json', import.meta.url),
      'utf8',
    ));
    const label = dictionary['app.skipToMain'];
    assert.equal(typeof label, 'string', locale + ' must define app.skipToMain');
    assert.ok(label.trim().length > 0, locale + ' must not have an empty skip-link label');
    labels.push(label);
  }
  assert.equal(new Set(labels).size, locales.length, 'each shipped locale must have its own translation');
});
