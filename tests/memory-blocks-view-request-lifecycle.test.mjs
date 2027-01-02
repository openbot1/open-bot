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

test('Memory Blocks independent operations have per-key completion ownership', () => {
  for (const marker of [
    'const mutationGenerationRef = useRef<Record<string, number>>({});',
    'const isActiveBot = (targetBotId: string) => mountedRef.current && activeBotIdRef.current === targetBotId;',
    'const beginMutation = (key: string, targetBotId: string) => {',
    "const isCurrent = beginMutation('create', targetBotId);",





    "const isCurrent = beginMutation('export', targetBotId);",
    "const isCurrent = beginMutation('import', targetBotId);",
    "const isCurrent = beginMutation('consolidate', targetBotId);",
    'void load(targetBotId);',
  ]) assert.ok(source.includes(marker), 'missing Memory Blocks action guard: ' + marker);
});

test('Memory Blocks serialize edit, delete, attach, share and read-only writes per bot/block', () => {
  assert.ok(source.includes('const blockMutationInFlightRef = useRef<Set<string>>(new Set());'));
  assert.ok(source.includes('const beginBlockMutation = (blockId: string, targetBotId: string) => {'));
  assert.ok(source.includes('const lockKey = `${targetBotId}:${blockId}`;'));
  for (const [startMarker, endMarker] of [
    ['const saveEdit = async', 'const remove = async'],
    ['const remove = async', 'const toggleAttach = async'],
    ['const toggleAttach = async', 'const share = async'],
    ['const share = async', 'const toggleReadOnly = async'],
    ['const toggleReadOnly = async', 'const exportAll = async'],
  ]) {
    const start = source.indexOf(startMarker);
    const body = source.slice(start, source.indexOf(endMarker, start));
    assert.ok(body.includes('beginBlockMutation(block.id, targetBotId)'));
    assert.ok(body.includes('finish();'));
  }
  assert.ok(source.includes('blockMutationInFlightRef.current.clear();'));
  const shareStart = source.indexOf('const share = async');
  const shareEnd = source.indexOf('const toggleReadOnly', shareStart);
  assert.ok(source.slice(shareStart, shareEnd).includes('await load(targetBotId);'));
});

test('Memory Blocks invalidates list and mutation work on unmount and bot switch', () => {
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;\s*invalidateMutations\(\);/);
  assert.match(source, /invalidateMutations\(\);\s*setEditingId\(''\);\s*setConfirmDeleteId\(''\);\s*setShareTargetId\(''\);/);
});
