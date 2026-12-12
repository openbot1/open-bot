import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/DashboardView.tsx', import.meta.url),
  'utf8',
);

test('Dashboard loading feedback is exposed as a polite status message', () => {
  assert.match(
    source,
    /<p\s+className="empty"\s+role="status"\s+aria-live="polite"\s+aria-atomic="true"\s+data-testid="dashboard-loading"/,
  );
  assert.match(source, /\{loading && \([\s\S]*?t\('dashboard\.loading'\)[\s\S]*?\)\}/);
});
