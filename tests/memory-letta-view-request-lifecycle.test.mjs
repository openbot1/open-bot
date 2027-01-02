import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryLettaView.tsx', import.meta.url),
  'utf8',
);

test('Memory Letta aggregate load is mounted-only and last-request-wins per bot', () => {
  for (const marker of [
    'const loadGenerationRef = useRef(0);',
    'const requestId = ++loadGenerationRef.current;',
    'activeBotIdRef.current === id && loadGenerationRef.current === requestId',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setLoading(false);',
  ]) assert.ok(source.includes(marker), 'missing Memory Letta load guard: ' + marker);
});

test('Memory Letta recall and archival searches can run independently and are scoped to exact bot/query', () => {
  for (const marker of [
    'const recallGenerationRef = useRef(0);',
    'const archivalGenerationRef = useRef(0);',
    'const [recallSearching, setRecallSearching] = useState(false);',
    'const [archivalSearching, setArchivalSearching] = useState(false);',
    'disabled={recallSearching}',
    'disabled={archivalSearching}',
    'activeBotIdRef.current === targetBotId && recallQueryRef.current.trim() === targetQuery && recallGenerationRef.current === requestId',
    'activeBotIdRef.current === targetBotId && archivalQueryRef.current.trim() === targetQuery && archivalGenerationRef.current === requestId',
    'if (isCurrent()) setRecallSearching(false);',
    'if (isCurrent()) setArchivalSearching(false);',
  ]) assert.ok(source.includes(marker), 'missing Memory Letta search guard: ' + marker);
  assert.match(source, /recallGenerationRef\.current \+= 1;\s*setRecallSearching\(false\);\s*setRecallHits\(\[\]\);\s*\}, \[recallQuery\]\);/);
  assert.match(source, /archivalGenerationRef\.current \+= 1;\s*setArchivalSearching\(false\);\s*setArchivalHits\(\[\]\);\s*setArchivalTotal\(0\);\s*\}, \[archivalQuery\]\);/);
});

test('Memory Letta query invalidation effects are registered once per independent search', () => {
  assert.equal((source.match(/\}, \[recallQuery\]\);/g) ?? []).length, 1);
  assert.equal((source.match(/\}, \[archivalQuery\]\);/g) ?? []).length, 1);
});

test('Memory Letta save, append and delete serialize per bot/block to avoid stale full-block writes', () => {
  assert.ok(source.includes('const blockMutationInFlightRef = useRef<Set<string>>(new Set());'));
  assert.ok(source.includes('const beginBlockMutation = (blockId: string, targetBotId: string) => {'));
  assert.ok(source.includes('const lockKey = `${targetBotId}:${blockId}`;'));
  for (const [startMarker, endMarker] of [
    ['const saveEdit = async', 'const append = async'],
    ['const append = async', 'const remove = async'],
    ['const remove = async', 'const searchRecall = async'],
  ]) {
    const start = source.indexOf(startMarker);
    const body = source.slice(start, source.indexOf(endMarker, start));
    assert.ok(body.includes('beginBlockMutation(block.id, targetBotId)'));
    assert.ok(body.includes('finish();'));
    if (startMarker === 'const append = async') assert.ok(body.includes('await load(targetBotId);'));
  }
  assert.ok(source.includes('blockMutationInFlightRef.current.clear();'));
});

test('Memory Letta independent block/proposal/Sleep mutations have per-key ownership', () => {
  for (const marker of [
    'const mutationGenerationRef = useRef<Record<string, number>>({});',
    'const beginMutation = (key: string, targetBotId: string) => {',
    'const isCurrent = beginMutation(`block:save:${block.id}`, targetBotId);',
    'const isCurrent = beginMutation(`block:append:${block.id}`, targetBotId);',
    'const isCurrent = beginMutation(`block:delete:${block.id}`, targetBotId);',
    'const isCurrent = beginMutation(`proposal:${proposal.id}`, targetBotId);',
    "const isCurrent = beginMutation('sleep', targetBotId);",
    'if (!isCurrent()) return;',
    'if (isCurrent()) setSleepRunning(false);',
    "if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memoryLetta.saveError')));",
  ]) assert.ok(source.includes(marker), 'missing Memory Letta mutation guard: ' + marker);
  assert.ok(source.includes('const invalidateMutations = () => {'));
});

test('Memory Letta invalidates all operations on unmount and bot change', () => {
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;\s*recallGenerationRef\.current \+= 1;\s*archivalGenerationRef\.current \+= 1;\s*invalidateMutations\(\);\s*exportGenerationRef\.current \+= 1;/);
  assert.match(source, /recallGenerationRef\.current \+= 1;\s*archivalGenerationRef\.current \+= 1;\s*invalidateMutations\(\);\s*exportGenerationRef\.current \+= 1;\s*setRecallHits\(\[\]\);\s*setArchivalHits\(\[\]\);/);
});
