import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const locales = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];

test('renderer root mounts the shared fatal-render boundary and keeps the global crash hook', () => {
  const source = read('apps/desktop/src/renderer/main.tsx');
  assert.match(source, /import RendererErrorBoundary from '\.\/components\/RendererErrorBoundary';/);
  assert.match(source, /<RendererErrorBoundary>\s*<App \/>\s*<\/RendererErrorBoundary>/);
  assert.match(source, /window\.addEventListener\('unhandledrejection'/);
});

test('shared error boundary reports privately, focuses an accessible fallback and offers reload', () => {
  const boundary = read('apps/desktop/src/renderer/components/RendererErrorBoundary.tsx');
  assert.match(boundary, /static getDerivedStateFromError/);
  assert.match(boundary, /componentDidCatch\(error: Error\)/);
  assert.match(boundary, /componentDidMount\(\): void[\s\S]*?this\.fallbackRef\.current\?\.focus\(\)/);
  assert.match(boundary, /componentDidUpdate\([\s\S]*?this\.fallbackRef\.current\?\.focus\(\)/);
  assert.match(boundary, /role="alert"/);
  assert.match(boundary, /aria-labelledby="renderer-error-title"/);
  assert.match(boundary, /className="renderer-error-screen"[\s\S]*?tabIndex=\{-1\}/);
  assert.match(boundary, /reportRendererError\(/);
  assert.match(boundary, /window\.location\.reload\(\)/);
  assert.match(boundary, /app\.rendererErrorTitle/);
  assert.match(boundary, /app\.rendererErrorDescription/);
  assert.match(boundary, /app\.rendererErrorReload/);
  assert.doesNotMatch(boundary, /\{\s*error\.(?:message|stack)/, 'raw exception details must not render');
});

test('renderer crash fallback copy is present in every supported locale', () => {
  const keys = ['app.rendererErrorTitle', 'app.rendererErrorDescription', 'app.rendererErrorReload'];
  for (const locale of locales) {
    const data = JSON.parse(read('apps/desktop/src/renderer/i18n/locales/' + locale + '.json'));
    for (const key of keys) {
      assert.equal(typeof data[key], 'string', locale + ' missing ' + key);
      assert.ok(data[key].trim().length > 0, locale + ' empty ' + key);
    }
  }
});

test('renderer crash fallback is responsive, theme-aware and supports forced colors', () => {
  const css = read('apps/desktop/src/renderer/styles.css');
  assert.match(css, /\.renderer-error-screen\s*\{[^}]*min-height:\s*100vh/s);
  assert.match(css, /\.renderer-error-card\s*\{[^}]*width:\s*min\(100%,\s*520px\)/s);
  assert.match(css, /background:\s*var\(--bg-panel\)/);
  assert.match(css, /\.renderer-error-card \.btn:focus-visible/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.match(css, /outline-color:\s*Highlight/);
});
