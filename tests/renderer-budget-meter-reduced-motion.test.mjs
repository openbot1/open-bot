import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const component = readFileSync(
  path.join(root, 'apps/desktop/src/renderer/components/BudgetMeter.tsx'),
  'utf8',
);
const css = readFileSync(path.join(root, 'apps/desktop/src/renderer/styles.css'), 'utf8');

test('budget meter segments respect the operating-system reduced-motion preference', () => {
  assert.match(component, /className="budget-meter-segment"/);
  assert.doesNotMatch(component, /transition:\s*['"]width 0\.3s['"]/);
  assert.match(css, /\.budget-meter-segment\s*\{\s*transition:\s*width 0\.3s;\s*\}/);
  assert.match(
    css,
    /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.budget-meter-segment\s*\{\s*transition:\s*none;\s*\}\s*\}/,
  );
});
