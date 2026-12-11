import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryV10View.tsx', import.meta.url),
  'utf8',
);

test('Memory V10 recall results are scoped to the initiating bot', () => {
  assert.match(source, /const recallRequestGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== recallRequestGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
});

test('Memory V10 timeline results are scoped to the initiating bot', () => {
  assert.match(source, /const timelineRequestGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== timelineRequestGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
});

test('Memory V10 quarantine and rollback results cannot publish stale notices or refresh old-bot data', () => {
  assert.match(source, /const quarantineRequestGeneration = useRef\(0\)/);
  assert.match(source, /const rollbackRequestGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== quarantineRequestGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /requestId !== rollbackRequestGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /await load\(requestBotId\)/);
});

test('Memory V10 invalidates pending actions and clears old-bot search UI on bot change', () => {
  assert.match(source, /recallRequestGeneration\.current \+= 1/);
  assert.match(source, /timelineRequestGeneration\.current \+= 1/);
  assert.match(source, /quarantineRequestGeneration\.current \+= 1/);
  assert.match(source, /rollbackRequestGeneration\.current \+= 1/);
  assert.match(source, /setRecallHits\(\[\]\);\s*setTimeline\(\[\]\);\s*setSearching\(''\)/);
});
