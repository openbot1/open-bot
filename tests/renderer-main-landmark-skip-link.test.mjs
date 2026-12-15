import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const renderer = readFileSync(
  new URL('../apps/desktop/src/renderer/App.tsx', import.meta.url),
  'utf8',
);
const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/styles.css', import.meta.url),
  'utf8',
);
const workspacePanel = readFileSync(
  new URL('../apps/desktop/src/renderer/components/WorkspacePanel.tsx', import.meta.url),
  'utf8',
);
const localeCodes = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];

test('desktop skip link precedes the persistent sidebar and targets one focusable main landmark', () => {
  assert.match(
    renderer,
    /<div className="app">\s*<a className="skip-link" href="#main-content">\{t\('app\.skipToMain'\)\}<\/a>\s*<Sidebar/,
  );
  assert.equal((renderer.match(/<main\b/g) ?? []).length, 1);
  assert.match(renderer, /<main id="main-content" tabIndex=\{-1\}/);
  assert.match(
    renderer,
    /<\/main>\s*<\/div>\s*\{\/\* v0\.60 \(UI-9\): approval tray/,
    'the approval tray remains outside the main landmark',
  );
});

test('skip link is visually hidden until keyboard focus and remains theme-aware', () => {
  assert.match(styles, /\.skip-link\s*\{[^}]*top:\s*-48px/);
  assert.match(styles, /\.skip-link:focus-visible\s*\{[^}]*top:\s*12px/);
  assert.match(styles, /\.skip-link:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/);
  assert.match(styles, /\.skip-link\s*\{[^}]*background:\s*var\(--bg-panel\)/);
});

test('skip link label exists in all supported desktop renderer locales', () => {
  for (const locale of localeCodes) {
    const dictionary = JSON.parse(readFileSync(
      new URL(`../apps/desktop/src/renderer/i18n/locales/${locale}.json`, import.meta.url),
      'utf8',
    ));
    assert.equal(typeof dictionary['app.skipToMain'], 'string', `${locale} label must exist`);
    assert.ok(dictionary['app.skipToMain'].trim().length > 0, `${locale} label must not be empty`);
  }
});


test('workspace view uses the application main landmark without adding a nested main', () => {
  assert.match(workspacePanel, /<div className="main workspace-page">/);
  assert.doesNotMatch(workspacePanel, /<main\b/);
});
