import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryV11View.tsx', import.meta.url),
  'utf8',
);

test('Memory V11 dashboard ignores stale shared/rendered/sleep results after bot changes', () => {
  assert.match(source, /const dashboardLoadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+dashboardLoadGeneration\.current/);
  assert.match(source, /requestId !== dashboardLoadGeneration\.current \|\| id !== activeBotIdRef\.current/);
  assert.match(source, /requestId === dashboardLoadGeneration\.current && id === activeBotIdRef\.current/);
});

test('Memory V11 block history is scoped to the current bot and selected block', () => {
  assert.match(source, /const historyLoadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+historyLoadGeneration\.current/);
  assert.match(source, /requestBotId === activeBotIdRef\.current/);
  assert.match(source, /historyBlockId === historyBlockIdRef\.current/);
});

test('Memory V11 invalidates both dashboard and history loads on changes/unmount', () => {
  assert.match(source, /dashboardLoadGeneration\.current \+= 1/);
  assert.match(source, /historyLoadGeneration\.current \+= 1/);
  assert.match(source, /historyBlockIdRef\.current = historyBlockId/);
});

test('Memory V11 preserves an existing selected shared block when it remains available', () => {
  assert.match(source, /setHistoryBlockId\(\(currentId\) => \{/);
  assert.match(source, /sh\.some\(\(block\) => block\.blockId === currentId\) \? currentId : sh\[0\]\.blockId/);
});
