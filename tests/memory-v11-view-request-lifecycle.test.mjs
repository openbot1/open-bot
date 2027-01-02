import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryV11View.tsx', import.meta.url),
  'utf8',
);

test('Memory v11 dashboard load is mounted-only and last-request-wins per bot', () => {
  for (const marker of [
    'const loadGenerationRef = useRef(0);',
    'const requestId = ++loadGenerationRef.current;',
    'activeBotIdRef.current === id && loadGenerationRef.current === requestId',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setLoading(false);',
  ]) assert.ok(source.includes(marker), 'missing Memory v11 load guard: ' + marker);
});

test('Memory v11 history reads are scoped to bot and block selection', () => {
  assert.ok(source.includes('const historyGenerationRef = useRef(0);'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && historyBlockIdRef.current === targetBlockId && historyGenerationRef.current === requestId'));
  assert.ok(source.includes('(rows) => { if (isCurrent()) setHistory(rows); }'));
  assert.ok(source.includes('return () => { historyGenerationRef.current += 1; };'));
});

test('Memory v11 diff results are scoped to the exact selected versions and block', () => {
  assert.ok(source.includes('const diffGenerationRef = useRef(0);'));
  assert.ok(source.includes('historyBlockIdRef.current === targetBlockId && diffFromRef.current === targetFrom && diffToRef.current === targetTo && diffGenerationRef.current === requestId'));
  assert.ok(source.includes('if (!isCurrent()) return;\n      setDiff(result);'));
});

test('Memory v11 rollback and Sleep completions cannot update a different bot view', () => {
  assert.ok(source.includes('const rollbackGenerationRef = useRef(0);'));
  assert.ok(source.includes('const sleepGenerationRef = useRef(0);'));
  assert.ok(source.includes('historyBlockIdRef.current === targetBlockId && rollbackGenerationRef.current === requestId'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && sleepGenerationRef.current === requestId'));
  assert.ok(source.includes('if (isCurrent()) setRunningSleep(false);'));
});

test('Memory v11 invalidates pending reads and actions on unmount and bot changes', () => {
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;\s*historyGenerationRef\.current \+= 1;\s*diffGenerationRef\.current \+= 1;\s*rollbackGenerationRef\.current \+= 1;\s*sleepGenerationRef\.current \+= 1;/);
  assert.match(source, /historyGenerationRef\.current \+= 1;\s*diffGenerationRef\.current \+= 1;\s*rollbackGenerationRef\.current \+= 1;\s*sleepGenerationRef\.current \+= 1;\s*historyBlockIdRef\.current = '';\s*setHistoryBlockId\(''\);/);
});
