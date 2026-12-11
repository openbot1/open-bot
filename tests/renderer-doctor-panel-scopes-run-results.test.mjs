import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/DoctorPanel.tsx', import.meta.url),
  'utf8',
);

test('DoctorPanel allows only one synchronous doctor IPC run at a time', () => {
  assert.match(source, /const runInFlight = useRef\(false\)/);
  assert.match(source, /if \([\s\S]*?runInFlight\.current[\s\S]*?\) return;/);
  assert.match(source, /runInFlight\.current = true;/);
  assert.match(source, /runInFlight\.current = false;/);
});

test('DoctorPanel ignores stale success and failure after unmount or invalidation', () => {
  assert.match(source, /const runGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== runGeneration\.current/);
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== runGeneration\.current\) return;/);
});

test('DoctorPanel cleanup invalidates pending diagnostics and prevents stale loading completion', () => {
  assert.match(source, /mountedRef\.current = false;\s*runGeneration\.current \+= 1;\s*runInFlight\.current = false;/);
  assert.match(source, /if \(mountedRef\.current && requestId === runGeneration\.current\) setRunning\(false\)/);
  assert.match(
    source,
    /if \(requestId === runGeneration\.current\) \{\s*runInFlight\.current = false;\s*if \(mountedRef\.current\) setRunning\(false\);\s*\}/,
    'a stale run completion cannot release a newer run after remount',
  );
});
