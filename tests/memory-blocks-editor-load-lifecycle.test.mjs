import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryBlocksEditor.tsx', import.meta.url),
  'utf8',
);

test('Memory Blocks list loads are scoped to the active bot and latest request', () => {
  for (const marker of [
    'const blocksLoadGenerationRef = useRef(0);',
    'const requestId = ++blocksLoadGenerationRef.current;',
    'activeBotIdRef.current === id && blocksLoadGenerationRef.current === requestId',
    'if (!mountedRef.current || activeBotIdRef.current !== id) return;',
    'if (isCurrent()) setLoading(false);',
  ]) assert.ok(source.includes(marker), 'missing block-list lifecycle guard: ' + marker);
});

test('Memory Blocks history results cannot replace another selected block or bot', () => {
  assert.ok(source.includes('const historyLoadGenerationRef = useRef(0);'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && selectedIdRef.current === block.id && historyLoadGenerationRef.current === requestId'));
  assert.ok(source.includes('const rows = await provider.getHistory(targetBotId, block.id);'));
  assert.ok(source.includes('if (!isCurrent()) return;'));
  assert.ok(source.includes('if (isCurrent()) setHistoryLoading(false);'));
});

test('Memory Blocks invalidates pending reads and resets selection on bot change/unmount', () => {
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*blocksLoadGenerationRef\.current \+= 1;\s*historyLoadGenerationRef\.current \+= 1;/);
  assert.match(source, /historyLoadGenerationRef\.current \+= 1;\s*selectedIdRef\.current = '';\s*setSelectedId\(''\);\s*setHistory\(\[\]\);\s*setHistoryLoading\(false\);\s*void loadBlocks\(activeBot\?\.id \?\? null\);/);
});

test('Memory Blocks clears stale history and loading when no block is selected', () => {
  assert.match(source, /if \(selected\) \{\s*void loadHistory\(selected\);\s*\} else \{\s*historyLoadGenerationRef\.current \+= 1;\s*setHistory\(\[\]\);\s*setHistoryLoading\(false\);\s*setHistoryAvailable\(true\);/);
});

test('Memory Blocks create/save/delete/restore mutations cannot write into a different bot or block view', () => {
  for (const marker of [
    'const isActiveBot = (targetBotId: string) => mountedRef.current && activeBotIdRef.current === targetBotId;',
    'if (!isActiveBot(targetBotId)) return;',
    'const isCurrent = () => isActiveBot(targetBotId) && selectedIdRef.current === targetBlockId;',
    'if (!isCurrent()) return;',
    "if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memoryBlockEditor.deleteError')));",
    "if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memoryBlockEditor.restoreError')));",
  ]) assert.ok(source.includes(marker), 'missing Memory Blocks mutation guard: ' + marker);
});
