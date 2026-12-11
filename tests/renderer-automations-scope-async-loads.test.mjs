import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AutomationsView.tsx', import.meta.url),
  'utf8',
);

test('AutomationsView ignores stale automation list and per-automation secret snapshots', () => {
  assert.match(source, /const automationLoadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+automationLoadGeneration\.current/);
  assert.match(source, /const isCurrent = \(\) => mountedRef\.current && requestId === automationLoadGeneration\.current/);
  assert.match(source, /if \(!isCurrent\(\)\) return;/);
});

test('Automation run-history event refreshes publish only the newest snapshot', () => {
  assert.match(source, /const runLoadGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== runLoadGeneration\.current/);
  assert.match(source, /requestId === runLoadGeneration\.current\) setRuns\(grouped\)/);
});

test('Composio trigger-definition reads are invalidated on newer load or unmount', () => {
  assert.match(source, /const composioDefsGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== composioDefsGeneration\.current/);
});

test('AutomationsView invalidates all asynchronous reads on unmount', () => {
  assert.match(
    source,
    /mountedRef\.current = false;\s*automationLoadGeneration\.current \+= 1;\s*runLoadGeneration\.current \+= 1;\s*composioDefsGeneration\.current \+= 1;/,
  );
});
