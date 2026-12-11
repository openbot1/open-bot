import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryV10View.tsx', import.meta.url),
  'utf8',
);

test('Memory V10 dashboard ignores stale stats, block, and quarantine responses', () => {
  assert.match(source, /const activeBotIdRef = useRef\(botId\)/);
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadGeneration\.current/);
  assert.match(source, /requestId !== loadGeneration\.current \|\| id !== activeBotIdRef\.current/);
  assert.match(source, /requestId === loadGeneration\.current && id === activeBotIdRef\.current/);
});

test('Memory V10 dashboard invalidates pending loads on bot change and unmount', () => {
  assert.match(
    source,
    /return \(\) => \{\s*loadGeneration\.current \+= 1;\s*\};[\s\S]*\}, \[botId\]\);/,
  );
});

test('Memory V10 empty-bot load clears dashboard data and stale errors', () => {
  assert.match(
    source,
    /if \(!id\) \{\s*setStats\(null\);\s*setBlocks\(\[\]\);\s*setQuarantine\(\[\]\);\s*setError\(''\);\s*setLoading\(false\);\s*return;/,
  );
});
