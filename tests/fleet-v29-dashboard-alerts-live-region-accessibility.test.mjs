import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/A2aFleetV29DashboardPanel.tsx', import.meta.url),
  'utf8',
);

test('Fleet v29 dashboard alert updates are announced politely', () => {
  const region = source.match(
    /<div\s+role="status"\s+aria-live="polite"\s+aria-atomic="false"\s+data-testid="fleet-v29-alerts-live-region"\s*>([\s\S]*?)<\/div>/,
  );

  assert.ok(region, 'the alert output must be inside a polite status region');
  assert.match(region[1], /view\.alerts\.length === 0/, 'the empty state must share the announcement region');
  assert.match(region[1], /t\('fleet\.v29\.noAlerts'\)/, 'the existing localized empty copy must be preserved');
  assert.match(region[1], /view\.alerts\.map\(\(alert\)/, 'updated alert items must be inside the announcement region');
});
