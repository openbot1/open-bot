import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryV11View.tsx', import.meta.url),
  'utf8',
);

test('Memory V11 diff results stay with the current bot and selected block', () => {
  assert.match(source, /const diffRequestGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== diffRequestGeneration\.current/);
  assert.match(source, /requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /requestBlockId !== historyBlockIdRef\.current/);
});

test('Memory V11 rollback completion and follow-up history stay with the initiating block', () => {
  assert.match(source, /const rollbackRequestGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== rollbackRequestGeneration\.current/);
  assert.match(source, /requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /requestBlockId !== historyBlockIdRef\.current/);
  assert.match(source, /setHistory\(fresh\)/);
});

test('Memory V11 sleep run and status refresh cannot overwrite a newly selected bot', () => {
  assert.match(source, /const sleepRequestGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== sleepRequestGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /requestId === sleepRequestGeneration\.current && requestBotId === activeBotIdRef\.current/);
});

test('Memory V11 invalidates diff/rollback and sleep operations on relevant selection changes', () => {
  assert.match(source, /diffRequestGeneration\.current \+= 1/);
  assert.match(source, /rollbackRequestGeneration\.current \+= 1/);
  assert.match(source, /sleepRequestGeneration\.current \+= 1/);
  assert.match(source, /\}, \[historyBlockId, activeBot\?\.id\]\);/);
  assert.match(source, /\}, \[activeBot\?\.id\]\);/);
});
