import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Run Replay uses a responsive two-pane run-history surface with theme-token styling', () => {
  const view = read('apps/desktop/src/renderer/components/RunReplayView.tsx');
  assert.match(view, /className="panel run-replay-view"/);
  assert.match(view, /className="run-history-layout"/);
  assert.match(view, /className="run-history-sidebar"/);
  assert.match(view, /className="run-history-detail"/);
  assert.match(view, /className="run-history-run-button"/);
  assert.match(view, /className="run-history-event-scroll"/);
  assert.match(view, /className="run-history-event-payload"/);
});

test('Event Stream uses reusable filter, summary, run-chip, bucket and event surfaces', () => {
  const view = read('apps/desktop/src/renderer/components/EventStreamView.tsx');
  for (const name of [
    'event-stream-view',
    'event-stream-heading',
    'event-stream-filters',
    'event-stream-run-filter',
    'event-stream-run-chip',
    'event-stream-summary',
    'event-stream-bucket-track',
    'event-stream-event',
    'event-stream-event-payload',
  ]) assert.ok(view.includes(name), 'missing Event Stream UI class ' + name);
  assert.match(view, /aria-label={t\('eventStream\.textPlaceholder'\)}/);
  assert.match(view, /type="search"/);
});

test('run-history UI has responsive, theme-aware, high-contrast and reduced-motion styles', () => {
  const css = read('apps/desktop/src/renderer/styles.css');
  assert.match(css, /\.run-history-layout\s*\{[^}]*grid-template-columns/s);
  assert.match(css, /\.run-history-run-item\.is-selected[\s\S]*?var\(--accent\)/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /@media \(max-width: 720px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.doesNotMatch(css.slice(css.indexOf('/* Run history —')), /#[0-9a-f]{3,8}\b/i);
});

test('Run Replay loading, empty and pagination states announce progress and results', () => {
  const view = read('apps/desktop/src/renderer/components/RunReplayView.tsx');
  assert.match(view, /\{loading && <p role="status" aria-live="polite" aria-atomic="true">\{t\('runlog\.loading'\)\}<\/p>\}/);
  assert.match(view, /className="empty" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(view, /role="status" aria-live="polite" aria-atomic="true" style=\{\{ color: 'var\(--text-dim\)'/);
  assert.match(view, /className="run-history-event-scroll" aria-busy=\{loadingMore\}/);
  assert.match(view, /<ul className="run-history-event-list" id="run-history-event-list">/);
  assert.match(view, /aria-controls="run-history-event-list"/);
  assert.match(view, /\{loadingMore \? t\('runlog\.loading'\) : t\('runlog\.loadMore'\)\}/);
  assert.match(view, /\{loadingMore && \(\s*<p role="status" aria-live="polite" aria-atomic="true">/);
});
