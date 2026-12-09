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
  assert.match(component, /role="progressbar"\s+aria-label=\{t\('budget\.title'\)\}\s+aria-valuenow=\{percent !== null \? Math\.round\(percent\) : undefined\}/);
  assert.doesNotMatch(component, /aria-valuenow=\{percent !== null \? Math\.round\(percent\) : 0\}/);
});
