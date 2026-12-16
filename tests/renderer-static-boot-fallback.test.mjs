import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

test('renderer HTML exposes a locale-neutral accessible boot fallback before JavaScript starts', () => {
  const html = read('apps/desktop/src/renderer/index.html');
  assert.match(html, /<html lang="und">/, 'the boot document must not guess the user locale before settings load');
  const i18n = read('apps/desktop/src/renderer/i18n/index.ts');
  assert.match(i18n, /let currentLocale: string = DEFAULT_LOCALE;/);
  assert.match(i18n, /if \\(typeof document !== 'undefined'\\) document\\.documentElement\\.lang = currentLocale;/,
    'the renderer must restore the default document language even without a saved locale');, 'the boot document must not guess the user's locale before settings load');
  assert.match(html, /<main id="boot-fallback" class="boot-fallback" role="status" aria-live="polite" aria-atomic="true" aria-label="Open Bot">/);
  assert.match(html, /class="boot-fallback"/, 'the static node must receive the layout class defined by styles.css');
  assert.match(html, /class="boot-fallback-spinner" aria-hidden="true"/);
  assert.match(html, /href="\.\/index\.html" aria-label="⟳" title="⟳">⟳<\/a>/);
  for (const localizedCopy of ['Đang khởi động Open Bot', 'Starting Open Bot', 'Iniciando Open Bot', 'Démarrage de Open Bot', 'Open Bot を起動中', '正在启动 Open Bot']) {
    assert.ok(!html.includes(localizedCopy), 'the pre-React fallback must not assume a locale');
  }
  assert.ok(html.indexOf('id="boot-fallback"') < html.indexOf('id="root"'));
  assert.ok(html.indexOf('id="root"') < html.indexOf('<script type="module"'));
});

test('React removes the static fallback only after committing its first tree', () => {
  const entry = read('apps/desktop/src/renderer/main.tsx');
  assert.match(entry, /import React, \{ useLayoutEffect \} from 'react';/);
  assert.match(entry, /function RemoveBootFallbackAfterCommit\(\): null/);
  assert.match(entry, /useLayoutEffect\(\(\) => \{\s*document\.getElementById\('boot-fallback'\)\?\.remove\(\);/);
  const renderCall = entry.indexOf('createRoot(rootEl).render(');
  const marker = entry.indexOf('<RemoveBootFallbackAfterCommit />');
  const boundary = entry.indexOf('<RendererErrorBoundary>');
  assert.ok(renderCall >= 0 && marker > renderCall && marker < boundary);
  assert.match(entry, /<RendererErrorBoundary>[\s\S]*?<App \/>[\s\S]*?<\/RendererErrorBoundary>/);
});

test('boot fallback is theme-aware, keyboard-visible and usable in Windows forced colors', () => {
  const css = read('apps/desktop/src/renderer/styles.css');
  assert.match(css, /\.boot-fallback\s*\{[^}]*min-height:\s*100vh/s);
  assert.match(css, /\.boot-fallback-card\s*\{[^}]*background:\s*var\(--bg-panel\)/s);
  assert.match(css, /\.boot-fallback-reload:focus-visible\s*\{[^}]*outline/s);
  assert.match(css, /@media \(forced-colors: active\)[\s\S]*?\.boot-fallback-reload:focus-visible[\s\S]*?outline-color:\s*Highlight/);
});
