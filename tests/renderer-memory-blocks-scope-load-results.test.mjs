import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryBlocksView.tsx', import.meta.url),
  'utf8',
);

test('MemoryBlocks list and consolidation status publish only for the current mounted bot load', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(source, /const activeBotIdRef = useRef\(activeBot\?\.id \?\? null\)/);
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadGeneration\.current/);
  assert.match(source, /requestId === loadGeneration\.current/);
  assert.match(source, /activeBotIdRef\.current === id/);
  assert.match(source, /if \(!isCurrent\(\)\) return;/);
});

test('MemoryBlocks view clears the previous bot snapshot before loading a new selection', () => {
  assert.match(source, /setBlocks\(\[\]\);\s*setConsolidateStatus\(null\);\s*void load\(activeBot\?\.id \?\? null\)/);
});

test('MemoryBlocks no-bot state and unmount both invalidate pending list requests', () => {
  assert.match(source, /if \(!id\) \{\s*setBlocks\(\[\]\);\s*setConsolidateStatus\(null\);\s*setLoading\(false\);\s*return;/);
  assert.match(source, /mountedRef\.current = false;\s*loadGeneration\.current \+= 1;/);
});

test('MemoryBlocks errors and loading completion are published only by the current request', () => {
  assert.match(source, /catch \(e\) \{\s*if \(!isCurrent\(\)\) return;\s*setError/);
  assert.match(source, /if \(isCurrent\(\)\) setLoading\(false\)/);
});
