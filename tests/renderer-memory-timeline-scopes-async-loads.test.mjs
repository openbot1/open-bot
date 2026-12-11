import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryTimelineView.tsx', import.meta.url),
  'utf8',
);

test('Memory Timeline ignores stale multi-IPC loads after bot selection changes', () => {
  assert.match(source, /const activeBotIdRef = useRef\(activeBot\?\.id \?\? null\)/);
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadGeneration\.current/);
  assert.match(source, /requestId !== loadGeneration\.current \|\| id !== activeBotIdRef\.current/);
  assert.match(source, /requestId === loadGeneration\.current && id === activeBotIdRef\.current/);
});

test('Memory Timeline invalidates old loads and restores when the active bot changes or the view unmounts', () => {
  assert.match(
    source,
    /return \(\) => \{\s*loadGeneration\.current \+= 1;\s*restoreGeneration\.current \+= 1;\s*\};[\s\S]*\}, \[activeBot\?\.id\]\);/,
  );
});

test('Memory Timeline prevents a restore for a previous bot from publishing notice or error', () => {
  assert.match(source, /const restoreGeneration = useRef\(0\)/);
  assert.match(source, /const restoreBotId = activeBot\?\.id/);
  assert.match(source, /requestId !== restoreGeneration\.current \|\| restoreBotId !== activeBotIdRef\.current/);
  assert.match(source, /requestId === restoreGeneration\.current && restoreBotId === activeBotIdRef\.current/);
});
