import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

test('renderer root is wrapped by the fatal-render error boundary', () => {
  const entry = read('apps/desktop/src/renderer/main.tsx');

  assert.match(entry, /import RendererErrorBoundary from '\.\/components\/RendererErrorBoundary';/);
  assert.match(
    entry,
    /<RendererErrorBoundary>\s*<App\s*\/>\s*<\/RendererErrorBoundary>/,
  );
});

test('renderer error boundary exposes an accessible, non-sensitive recovery state', () => {
  const boundary = read('apps/desktop/src/renderer/components/RendererErrorBoundary.tsx');

  assert.match(boundary, /static getDerivedStateFromError/);
  assert.match(boundary, /componentDidCatch/);
  assert.match(boundary, /role="alert"/);
  assert.match(boundary, /aria-labelledby="renderer-error-title"/);
  assert.match(boundary, /window\.location\.reload\(\)/);
  assert.match(boundary, /reportRendererError/);
  assert.doesNotMatch(boundary, /\{\s*this\.props\.error\.message\s*\}/);
});


test('renderer recovery copy exists in every supported locale', () => {
  for (const locale of ['vi', 'en', 'zh', 'ja', 'es', 'fr']) {
    const dictionary = JSON.parse(read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`));
    for (const key of ['renderer.error.title', 'renderer.error.message', 'renderer.error.reload']) {
      assert.equal(typeof dictionary[key], 'string', `${locale} is missing ${key}`);
      assert.notEqual(dictionary[key].trim(), '', `${locale} has an empty ${key}`);
    }
  }
});
