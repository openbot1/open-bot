import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AcpControlCenterView.tsx', import.meta.url),
  'utf8',
);

test('ACP agent actions and budget saves share one synchronous in-flight guard', () => {
  assert.match(source, /const actionInFlight = useRef\(false\)/);
  assert.match(source, /const beginAction = \(agentId: string\): boolean => \{/);
  assert.match(source, /if \(!mountedRef\.current \|\| actionInFlight\.current\) return false;/);
  assert.match(source, /const finishAction = \(\) => \{/);
});

test('ACP runAction and saveBudget use the shared lock and mounted guards', () => {
  const runStart = source.indexOf('const runAction = useCallback');
  const runEnd = source.indexOf('\n  const openBudgetEditor', runStart);
  const run = source.slice(runStart, runEnd);
  assert.match(run, /beginAction\(agentId\)/);
  assert.match(run, /finishAction\(\)/);
  assert.match(run, /if \(mountedRef\.current\) setError/);

  const budgetStart = source.indexOf('const saveBudget = async');
  const budgetEnd = source.indexOf('\n  const loadHistory', budgetStart);
  const budget = source.slice(budgetStart, budgetEnd);
  assert.match(budget, /beginAction\(agentId\)/);
  assert.match(budget, /finishAction\(\)/);
  assert.match(budget, /if \(mountedRef\.current\) setError/);
});

test('ACP action buttons all respect the shared busy slot', () => {
  assert.match(source, /disabled=\{busy !== null\}/);
  assert.match(source, /disabled=\{busy !== null \|\| !agent\.enabled\}/);
  assert.doesNotMatch(source, /disabled=\{busy ===/);
});

test('ACP parent snapshot, discovery, history and report latest-wins read guards remain', () => {
  assert.match(source, /snapshotLoadGeneration/);
  assert.match(source, /discoveryGeneration/);
  assert.match(source, /historyGeneration\.current\[agentId\]/);
  assert.match(source, /reportGeneration\.current\[agentId\]/);
});
