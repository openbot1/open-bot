import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/PlanView.tsx', import.meta.url),
  'utf8',
);

test('individual Planner step errors are announced as atomic alerts', () => {
  assert.match(
    source,
    /\{step\.error && \(\s*<div style=\{\{ fontSize: 13, color: '#b91c1c' \}\} role="alert" aria-atomic="true">\{step\.error\}<\/div>\s*\)\}/,
  );
});

test('failed Planner steps retain their existing retry and skip controls', () => {
  assert.match(
    source,
    /\{step\.status === 'failed' && \(\s*<button\s+className="btn secondary"\s+onClick=\{\(\) => stepAction\(\(s\) => retryUiStep\(s, selectedPlan\.id, step\.id\)\)\}/,
  );
  assert.match(
    source,
    /\{\(step\.status === 'pending' \|\| step\.status === 'failed'\) && \(/,
  );
  assert.match(source, /skipUiStep\(s, selectedPlan\.id, step\.id\)/);
});
