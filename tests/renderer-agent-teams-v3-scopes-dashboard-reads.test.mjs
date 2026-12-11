import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentTeamsV3View.tsx', import.meta.url),
  'utf8',
);

test('Agent Teams V3 dashboard reads are latest-wins while mounted', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadGeneration\.current/);
  assert.match(source, /requestId === loadGeneration\.current/);
  assert.match(source, /if \(isCurrent\(\)\) setLoading\(false\)/);
});

test('changing selected team does not invalidate the stable dashboard loader callback', () => {
  assert.match(source, /const selectedIdRef = useRef\(selectedId\)/);
  assert.match(source, /selectedIdRef\.current = selectedId/);
  assert.match(source, /const currentSelection = selectedIdRef\.current/);
  assert.match(source, /\}, \[t\]\);/);
  assert.doesNotMatch(source, /\}, \[selectedId, t\]\);/);
});

test('Agent Teams V3 dashboard load errors and unmount cleanup are guarded', () => {
  assert.match(source, /catch \{\s*if \(isCurrent\(\)\) setError/);
  assert.match(source, /mountedRef\.current = false;\s*loadGeneration\.current \+= 1;/);
});
