import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/RunReplayView.tsx', import.meta.url),
  'utf8',
);
const effectStart = source.indexOf('// Load events + verify + replay when the run or filter changes.');
const effectEnd = source.indexOf('\n  const selected', effectStart);
const effect = source.slice(effectStart, effectEnd);

test('Run Replay ignores late verification and replay results from a superseded selection', () => {
  assert.ok(effectStart >= 0 && effectEnd > effectStart, 'run-selection effect must exist');
  assert.match(effect, /const gen = loadGenRef\.current;/);
  assert.match(effect, /if \(gen === loadGenRef\.current && v !== null\) setVerification\(v\);/);
  assert.match(effect, /if \(gen === loadGenRef\.current && r !== null\) setReplay\(r\);/);
});

test('Run Replay invalidates pending responses when its selection effect is replaced or unmounted', () => {
  assert.match(
    effect,
    /return \(\) => \{\s*if \(gen === loadGenRef\.current\) loadGenRef\.current \+= 1;\s*\};/,
  );
});
