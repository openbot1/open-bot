import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

test('renderer HTML keeps an accessible startup fallback before JavaScript runs', () => {
  const html = read('apps/desktop/src/renderer/index.html');

  assert.match(html, /<main id="boot-fallback" role="status" aria-live="polite">/);
  assert.match(html, /Open Bot đang khởi động/);
  assert.ok(html.indexOf('id="boot-fallback"') < html.indexOf('id="root"'));
  assert.match(html, /<script type="module" src="\/main\.tsx"><\/script>/);
});

test('renderer removes the startup fallback only after React commits its first tree', () => {
  const entry = read('apps/desktop/src/renderer/main.tsx');
  const rootGuard = entry.indexOf("if (!rootEl) throw new Error(t('app.rootMissing'));");
  const renderCall = entry.indexOf('createRoot(rootEl).render(');
  const effect = entry.indexOf('useLayoutEffect(() => {');
  const removeFallback = entry.indexOf("document.getElementById('boot-fallback')?.remove();");
  const commitMarker = entry.indexOf('<RemoveBootFallbackAfterCommit />');
  const errorBoundary = entry.indexOf('<RendererErrorBoundary>');

  assert.ok(rootGuard >= 0, 'missing root remains a fail-closed startup error');
  assert.ok(renderCall > rootGuard, 'React render follows the root guard');
  assert.ok(effect >= 0 && removeFallback > effect, 'fallback removal must happen in a layout effect');
  assert.ok(commitMarker > renderCall && commitMarker < errorBoundary, 'removal marker commits outside the app error boundary');
  assert.equal(
    entry.trimEnd().endsWith("document.getElementById('boot-fallback')?.remove();"),
    false,
    'no eager post-render removal',
  );
});
