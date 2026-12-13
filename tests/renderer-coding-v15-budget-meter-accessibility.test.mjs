import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/CodingV15Panel.tsx', import.meta.url),
  'utf8',
);

test('Coding V15 token and cost progressbars use their existing localized accessible names', () => {
  assert.match(source, /function MeterBar\(\{ percent, overCap, label \}: \{ percent: number \| null; overCap: boolean; label: string \}\)/);
  assert.match(source, /role="progressbar"\s+aria-valuenow=\{percent === null \? undefined : Math\.round\(percent\)\}\s+aria-valuemin=\{0\}\s+aria-valuemax=\{100\}\s+aria-label=\{label\}/);
  assert.ok(source.includes("<MeterBar percent={panel.budget.tokensPercent} overCap={panel.budget.overCap} label={t('codingV15.budgetTokens')} />"));
  assert.ok(source.includes("<MeterBar percent={panel.budget.costPercent} overCap={panel.budget.overCap} label={t('codingV15.budgetCost')} />"));
});
