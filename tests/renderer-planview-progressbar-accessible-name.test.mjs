import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/PlanView.tsx', import.meta.url),
  'utf8',
);

test('Planner progressbar is named by the visible localized progress summary', () => {
  const progressbar = source.match(/<div\\s+role="progressbar"[^>]*>/)?.[0];
  assert.ok(progressbar, 'Planner progressbar should be present');
  assert.match(progressbar, /aria-labelledby="planner-progress-summary"/);

  const summary = source.match(/<p id="planner-progress-summary"[\\s\\S]*?<\\/p>/)?.[0];
  assert.ok(summary, 'visible progress summary should provide the referenced label');
  assert.match(summary, /t\\('planner\\.progress'/);
});

test('Planner progressbar retains its numeric range and live percentage value', () => {
  const progressbar = source.match(/<div\\s+role="progressbar"[^>]*>/)?.[0] ?? '';
  assert.match(progressbar, /aria-valuenow={progress\\.percent}/);
  assert.match(progressbar, /aria-valuemin={0}/);
  assert.match(progressbar, /aria-valuemax={100}/);
});
