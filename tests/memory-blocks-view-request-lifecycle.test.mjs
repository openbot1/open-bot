import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryBlocksView.tsx', import.meta.url),
  'utf8',
);

test('Memory Blocks dashboard load is mounted-only and last-request-wins', () => {
  for (const marker of [
    'const loadGenerationRef = useRef(0);',
    'const requestId = ++loadGenerationRef.current;',
    'activeBotIdRef.current === id && loadGenerationRef.current === requestId',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setLoading(false);',
  ]) assert.ok(source.includes(marker), 'missing Memory Blocks load guard: ' + marker);
});

test('Memory Blocks mutations bind state changes and reloads to the initiating bot/action', () => {
  for (const marker of [
    'const mutationGenerationRef = useRef(0);',
    'const isActiveBot = (targetBotId: string) => mountedRef.current && activeBotIdRef.current === targetBotId;',
    'const isCurrent = () => isActiveBot(targetBotId) && mutationGenerationRef.current === requestId;',
    'if (!isCurrent()) return;',
    'void load(targetBotId);',
    'if (isCurrent()) setConfirmDeleteId(\'\');',
  ]) assert.ok(source.includes(marker), 'missing Memory Blocks action guard: ' + marker);
});

test('Memory Blocks invalidates list and mutation work on unmount and bot switch', () => {
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;\s*mutationGenerationRef\.current \+= 1;/);
  assert.match(source, /mutationGenerationRef\.current \+= 1;\s*setEditingId\(''\);\s*setConfirmDeleteId\(''\);\s*setShareTargetId\(''\);/);
});
