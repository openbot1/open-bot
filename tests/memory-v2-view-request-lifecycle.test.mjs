import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryV2View.tsx', import.meta.url),
  'utf8',
);

test('Memory v2 dashboard load is last-request-wins and mounted-only per bot', () => {
  for (const marker of [
    'const loadGenerationRef = useRef(0);',
    'const requestId = ++loadGenerationRef.current;',
    'activeBotIdRef.current === id && loadGenerationRef.current === requestId',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setLoading(false);',
  ]) assert.ok(source.includes(marker), 'missing Memory v2 load guard: ' + marker);
});

test('Memory v2 hybrid search is owned by current bot and exact query', () => {
  assert.ok(source.includes('const searchGenerationRef = useRef(0);'));
  assert.ok(source.includes('const queryRef = useRef(query);'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && queryRef.current.trim() === targetQuery && searchGenerationRef.current === requestId'));
  assert.ok(source.includes('if (isCurrent()) setSearching(false);'));
  assert.match(source, /searchGenerationRef\.current \+= 1;\s*setSearching\(false\);\s*setSearch\(null\);\s*\}, \[query\]\);/);
});

test('Memory v2 sleep configuration and manual run cannot write to another bot view', () => {
  assert.ok(source.includes('const sleepConfigGenerationRef = useRef(0);'));
  assert.ok(source.includes('const sleepRunGenerationRef = useRef(0);'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && sleepConfigGenerationRef.current === requestId'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && sleepRunGenerationRef.current === requestId'));
  assert.ok(source.includes('if (isCurrent()) setError(redactMemoryErrorMessage(e, t(\'memoryV2.saveError\')));'));
});

test('Memory v2 invalidates all pending reads and actions on unmount and bot change', () => {
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;\s*searchGenerationRef\.current \+= 1;\s*sleepConfigGenerationRef\.current \+= 1;\s*sleepRunGenerationRef\.current \+= 1;/);
  assert.match(source, /searchGenerationRef\.current \+= 1;\s*sleepConfigGenerationRef\.current \+= 1;\s*sleepRunGenerationRef\.current \+= 1;\s*setSearch\(null\);/);
});
