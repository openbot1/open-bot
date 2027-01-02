import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetScheduleTab.tsx', import.meta.url),
  'utf8',
);

test('Fleet Schedule queue reads are last-request-wins', () => {
  assert.ok(source.includes('const queueRequestIdRef = useRef(0);'));
  assert.match(source, /const requestId = \+\+queueRequestIdRef\.current;/);
  assert.match(source, /const isCurrent = \(\) => mountedRef\.current && queueRequestIdRef\.current === requestId;/);
  assert.match(source, /if \(!isCurrent\(\)\) return;/);
  assert.match(source, /setQueue\(Array\.isArray\(data\) \? data : \[\]\);/);
});

test('Fleet Schedule invalidates in-flight queue reads on unmount', () => {
  assert.ok(source.includes('const mountedRef = useRef(false);'));
  assert.match(source, /mountedRef\.current = true;\s*void loadQueue\(\);\s*return \(\) => \{\s*mountedRef\.current = false;\s*queueRequestIdRef\.current \+= 1;/);
});

test('a rejected current queue read clears stale rows without blocking placement planning', () => {
  assert.match(source, /catch \{\s*if \(isCurrent\(\)\) setQueue\(\[\]\);\s*\/\/ Queue is best-effort on load; planning still works without it\./);
  assert.ok(source.includes('async function handlePlan()'));
});
