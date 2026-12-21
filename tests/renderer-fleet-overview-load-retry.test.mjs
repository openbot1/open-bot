import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetOverviewTab.tsx', import.meta.url),
  'utf8',
);

test('Fleet Overview exposes load failures as atomic alerts', () => {
  assert.match(
    source,
    /<p[^>]*role="alert"[^>]*aria-atomic="true"[^>]*data-testid="fleet-overview-load-error">/,
  );
  assert.match(source, /error \?\? t\('fleetOverview\.loadError'\)/);
});

test('Fleet Overview keeps a retry action available when the overview cannot load', () => {
  const errorBranchStart = source.indexOf('  if (error || !overview)');
  const errorBranchEnd = source.indexOf('\n\n  const ramPct', errorBranchStart);
  assert.ok(errorBranchStart >= 0 && errorBranchEnd > errorBranchStart);

  const errorBranch = source.slice(errorBranchStart, errorBranchEnd);
  assert.match(errorBranch, /data-testid="fleet-overview-retry"/);
  assert.match(errorBranch, /onClick=\{\(\) => void load\(\)\}/);
  assert.match(errorBranch, /t\('fleet\.refresh'\)/);
});

test('Fleet Overview preserves the existing IPC read and normal refresh path', () => {
  assert.match(
    source,
    /callOpenBot<FleetOverviewView>\('fleet:overview', 'getFleetOverview'\)/,
  );
  assert.match(source, /useEffect\(\(\) => \{\s*void load\(\);\s*\}, \[load\]\)/);
  assert.match(source, /onClick=\{\(\) => void load\(\)\}/);
});
