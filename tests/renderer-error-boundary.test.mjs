import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const locales = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];

test('renderer root catches render failures and reports them without showing raw errors', () => {
  const source = read('apps/desktop/src/renderer/main.tsx');
  const start = source.indexOf('class RendererErrorBoundary');
  const end = source.indexOf('\nconst rootEl', start);
  assert.ok(start >= 0 && end > start, 'renderer error boundary is defined before mounting the root');
  const boundary = source.slice(start, end);

  assert.match(boundary, /static getDerivedStateFromError/);
  assert.match(boundary, /componentDidCatch\(error: Error\)/);
  const mountStart = boundary.indexOf('componentDidMount(): void');
  const updateStart = boundary.indexOf('componentDidUpdate(', mountStart);
  assert.ok(mountStart >= 0 && updateStart > mountStart, 'initial fallback focus is handled on mount as well as later updates');
  assert.match(boundary.slice(mountStart, updateStart), /if \(this\.state\.hasError\)[\s\S]*?fallbackRef\.current\?\.focus\(\)/, 'a crash on the first render focuses the fallback after it is mounted');
  assert.match(boundary, /reportRendererError\(/);
  assert.match(boundary, /role="alert"/);
  assert.match(boundary, /aria-labelledby="renderer-error-title"/);
  assert.match(boundary, /<main[\s\S]*?className="renderer-error-screen"[\s\S]*?tabIndex={-1}/);
  const alertStart = boundary.indexOf('role="alert"');
  const alertEnd = boundary.indexOf('</div>', alertStart);
  const reloadButtonStart = boundary.indexOf('<button', alertEnd);
  assert.ok(alertStart >= 0 && alertEnd > alertStart && reloadButtonStart > alertEnd, 'the alert region closes before the recovery action');
  assert.doesNotMatch(boundary.slice(alertStart, alertEnd), /<button/, 'interactive recovery action stays outside the alert live region');
  assert.match(boundary, /fallbackRef\.current\?\.focus\(\)/);
  assert.match(boundary, /window\.location\.reload\(\)/);
  assert.match(boundary, /app\.rendererErrorTitle/);
  assert.match(boundary, /app\.rendererErrorDescription/);
  assert.match(boundary, /app\.rendererErrorReload/);
  assert.doesNotMatch(boundary, /\{\s*error\.(?:message|stack)/, 'raw exception details must not render');

  assert.match(source, /<RendererErrorBoundary>\s*<App \/>\s*<\/RendererErrorBoundary>/);
  assert.match(source, /window\.addEventListener\('unhandledrejection'/, 'the global crash hook remains installed');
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
