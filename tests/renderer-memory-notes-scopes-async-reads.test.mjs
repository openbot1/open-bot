import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryNotesView.tsx', import.meta.url),
  'utf8',
);

test('Memory Notes list/conflict loading is scoped to the active bot and orphans filter', () => {
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== loadGeneration\.current/);
  assert.match(source, /id !== activeBotIdRef\.current/);
  assert.match(source, /requestOrphansOnly !== orphansOnlyRef\.current/);
});

test('Memory Notes search results are scoped to the initiating bot and query', () => {
  assert.match(source, /const searchGeneration = useRef\(0\)/);
  assert.match(source, /requestQuery !== queryRef\.current\.trim\(\)/);
  assert.match(source, /requestBotId !== activeBotIdRef\.current/);
});

test('Memory Notes selected detail is scoped to the current bot and note', () => {
  assert.match(source, /const detailGeneration = useRef\(0\)/);
  assert.match(source, /id !== selectedIdRef\.current/);
  assert.match(source, /setSelected\(null\)/);
});

test('Memory Notes graph and timeline reads are scoped to current bot and invalidate on close', () => {
  assert.match(source, /const graphGeneration = useRef\(0\)/);
  assert.match(source, /const timelineGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== graphGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /requestId !== timelineGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /graphGeneration\.current \+= 1;\s*setShowGraph\(false\)/);
  assert.match(source, /timelineGeneration\.current \+= 1;\s*setShowTimeline\(false\)/);
});

test('Memory Notes invalidates all read families when bot/filter changes or view unmounts', () => {
  assert.match(source, /loadGeneration\.current \+= 1;\s*searchGeneration\.current \+= 1;\s*detailGeneration\.current \+= 1;\s*graphGeneration\.current \+= 1;\s*timelineGeneration\.current \+= 1/);
});

test('Memory Notes post-mutation reload and detail selection use the current bot ref', () => {
  assert.match(source, /const reload = \(\) => load\(activeBotIdRef\.current\)/);
  assert.match(source, /if \(!requestBotId \|\| requestBotId !== activeBotIdRef\.current\) return;/);
  assert.match(source, /selectedIdRef\.current = '';/);
});

test('Memory Notes has one guarded detail-selection handler', () => {
  assert.equal((source.match(/const doSelect = async/g) || []).length, 1);
  assert.match(source, /const requestId = \+\+detailGeneration\.current/);
  assert.match(source, /requestId !== detailGeneration\.current/);
});
