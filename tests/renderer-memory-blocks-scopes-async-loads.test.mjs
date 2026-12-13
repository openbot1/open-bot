import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryBlocksView.tsx', import.meta.url),
  'utf8',
);

test('Memory Blocks ignores stale list/status results after bot selection changes', () => {
  assert.match(source, /const activeBotIdRef = useRef\(activeBot\?\.id \?\? null\)/);
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadGeneration\.current/);
  assert.match(source, /requestId !== loadGeneration\.current \|\| id !== activeBotIdRef\.current/);
  assert.match(source, /requestId === loadGeneration\.current && id === activeBotIdRef\.current/);
});

test('Memory Blocks invalidates pending loads on bot change and unmount', () => {
  assert.match(
    source,
    /return \(\) => \{\s*loadGeneration\.current \+= 1;\s*\};[\s\S]*\}, \[activeBot\?\.id\]\);/,
  );
});

test('Memory Blocks refresh requests always use the current bot and share the same guard', () => {
  assert.match(source, /const refresh = \(\) => \{\s*setNotice\(''\);\s*void load\(activeBot\?\.id \?\? null\);\s*\};/);
  assert.match(source, /window\.openBot\.listMemoryBlocks\(\{ botId: id, includeDetached: true \}\)/);
  assert.match(source, /window\.openBot\.consolidateMemory\(\{ botId: id, action: 'status' \}\)/);
});
