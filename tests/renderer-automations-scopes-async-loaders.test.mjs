import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AutomationsView.tsx', import.meta.url),
  'utf8',
);

test('Automations list and credential-presence snapshot only publish from the newest mounted load', () => {
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadGeneration\.current/);
  assert.match(source, /requestId !== loadGeneration\.current/);
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== loadGeneration\.current\) return;/);
});

test('Automation run-history refresh events cannot publish stale run snapshots', () => {
  assert.match(source, /const runsGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+runsGeneration\.current/);
  assert.match(source, /requestId !== runsGeneration\.current/);
  assert.match(source, /requestId === runsGeneration\.current\) setRuns\(grouped\)/);
});

test('Lazy Composio trigger definitions ignore stale and unmounted responses', () => {
  assert.match(source, /const composioDefsGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== composioDefsGeneration\.current/);
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== composioDefsGeneration\.current\) return;/);
});

test('Automations invalidates all three loader families when the screen unmounts', () => {
  assert.match(
    source,
    /mountedRef\.current = false;\s*loadGeneration\.current \+= 1;\s*runsGeneration\.current \+= 1;\s*composioDefsGeneration\.current \+= 1;/,
  );
});
