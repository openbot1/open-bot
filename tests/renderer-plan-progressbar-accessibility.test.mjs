import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/PlanView.tsx', import.meta.url),
  'utf8',
);

test('Planner progressbar has a plan-specific accessible name and localized progress summary', () => {
  assert.match(
    source,
    /role="progressbar"\s+aria-valuenow=\{progress\.percent\}\s+aria-valuemin=\{0\}\s+aria-valuemax=\{100\}\s+aria-label=\{`\$\{selectedPlan\.title\}: \$\{t\('planner\.progress', \{[\s\S]*?skipped: String\(progress\.skipped\),[\s\S]*?\}\)\}`\}/,
    'the progressbar accessible name must identify the selected plan and reuse the localized progress summary',
  );
});
