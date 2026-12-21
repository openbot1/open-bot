import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const component = readFileSync(
  path.join(root, 'apps/desktop/src/renderer/components/BudgetMeter.tsx'),
  'utf8',
);

test('budget meter progressbar has an accessible name and omits an unavailable value', () => {
  assert.match(component, /role="progressbar"\s+aria-label=\{t\('budget\.title'\)\}\s+aria-valuenow=\{ariaValueNow\}/);
  assert.match(
    component,
    /const ariaValueNow\s*=\s*percent !== null && Number\.isFinite\(percent\)\s*\?\s*Math\.min\(100, Math\.max\(0, Math\.round\(percent\)\)\)\s*:\s*undefined;/,
  );
  assert.match(component, /aria-valuemin=\{0\}\s+aria-valuemax=\{100\}/);
  assert.ok(component.includes('percent > 100'));
  assert.ok(component.includes('Math.round(percent)'));
  assert.ok(component.includes("t('budget.exceeded')"));
  assert.doesNotMatch(component, /aria-valuenow=\{percent !== null/);
});
