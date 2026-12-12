import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/DashboardView.tsx', import.meta.url),
  'utf8',
);

test('Dashboard announces its loading state to assistive technology', () => {
  assert.match(
    source,
    /role="status"[\s\S]*?aria-live="polite"[\s\S]*?aria-atomic="true"[\s\S]*?data-testid="dashboard-loading"/,
  );
  assert.match(source, /\{loading && \([\s\S]*?t\('dashboard\.loading'\)[\s\S]*?\)\}/);
});

test('Dashboard marks the results region busy until aggregation completes', () => {
  assert.match(source, /<div data-testid="dashboard-content" aria-busy=\{loading\}>/);
  assert.match(
    source,
    /aria-busy=\{loading\}>[\s\S]*?!loading && stats && \(/,
    'the asynchronously populated dashboard cards and table live in the busy region',
  );
  assert.match(
    source,
    /\{loading && \([\s\S]*?data-testid="dashboard-loading"[\s\S]*?\)\}[\s\S]*?<div data-testid="dashboard-content"/,
    'the live loading status stays outside the aria-busy results region',
  );
});
