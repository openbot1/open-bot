import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Agent Marketplace templates and published lists are latest-wins while mounted', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadGeneration\.current/);
  assert.match(source, /requestId === loadGeneration\.current/);
  assert.match(source, /if \(isCurrent\(\)\) setLoading\(false\)/);
});

test('Agent Marketplace initial load, retry and post-action refresh share guarded loader', () => {
  assert.match(source, /window\.openBot\.listTemplates\(\)/);
  assert.match(source, /window\.openBot\.listMarketplace\(\)/);
  assert.match(source, /onClick=\{\(\) => void load\(\)\}/);
  assert.match(source, /await load\(\)/);
});

test('Agent Marketplace read results and cleanup are unmount scoped', () => {
  assert.match(source, /if \(!mountedRef\.current\) return;/);
  assert.match(source, /if \(isCurrent\(\)\) setError/);
  assert.match(source, /mountedRef\.current = false;\s*loadGeneration\.current \+= 1;/);
});
