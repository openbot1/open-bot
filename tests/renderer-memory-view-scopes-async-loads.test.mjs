import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryView.tsx', import.meta.url),
  'utf8',
);

test('Memory view ignores stale results from bot changes and overlapping search queries', () => {
  assert.match(source, /const activeBotIdRef = useRef\(activeBot\?\.id \?\? null\)/);
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadGeneration\.current/);
  assert.match(source, /requestId !== loadGeneration\.current \|\| id !== activeBotIdRef\.current/);
  assert.match(source, /requestId === loadGeneration\.current && id === activeBotIdRef\.current/);
  assert.match(source, /query: q\.trim\(\)/);
});

test('Memory view invalidates pending reads on bot change and unmount', () => {
  assert.match(
    source,
    /return \(\) => \{\s*loadGeneration\.current \+= 1;\s*\};[\s\S]*\}, \[activeBot\?\.id\]\);/,
  );
});

test('Memory view search uses the same generation-guarded load path', () => {
  assert.match(source, /const search = \(\) => \{\s*setNotice\(''\);\s*void load\(activeBot\?\.id \?\? null, query\);\s*\};/);
});
