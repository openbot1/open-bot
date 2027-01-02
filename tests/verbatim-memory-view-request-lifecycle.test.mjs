import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VerbatimMemoryView.tsx', import.meta.url),
  'utf8',
);

test('Verbatim dashboard load is mounted-only and scoped to bot/wing/room filters', () => {
  for (const marker of [
    'const loadGenerationRef = useRef(0);',
    'const requestId = ++loadGenerationRef.current;',
    'activeBotIdRef.current === id && loadGenerationRef.current === requestId',
    'if (isCurrent()) setLoading(false);',
  ]) assert.ok(source.includes(marker), 'missing Verbatim load guard: ' + marker);
});

test('Verbatim search and pagination are scoped to exact input and selected bot/filter', () => {
  assert.ok(source.includes('const searchGenerationRef = useRef(0);'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && queryRef.current.trim() === targetQuery && wingRef.current === targetWing && roomRef.current === targetRoom && searchGenerationRef.current === requestId'));
  assert.ok(source.includes('const pageGenerationRef = useRef(0);'));
  assert.ok(source.includes('const offset = rows.length;'));
  assert.ok(source.includes('if (isCurrent()) setLoadingMore(false);'));
});

test('Verbatim delete/backfill/consolidate/dedup and export completions are mounted/request scoped', () => {
  for (const marker of [
    'const mutationGenerationRef = useRef<Record<string, number>>({});',
    'const beginMutation = (key: string, targetBotId: string) => {',
    'const isCurrent = beginMutation(`delete:${id}`, targetBotId);',
    "const isCurrent = beginMutation('backfill', targetBotId);",
    "const isCurrent = beginMutation('consolidate', targetBotId);",
    "const isCurrent = beginMutation('dedup', targetBotId);",
    'const exportGenerationRef = useRef(0);',
    'const invalidateMutations = () => {',
    'activeBotIdRef.current === targetBotId && exportGenerationRef.current === requestId',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setConsolidating(false);',
  ]) assert.ok(source.includes(marker), 'missing Verbatim action guard: ' + marker);
});

test('Verbatim invalidates all outstanding requests on unmount and resets bot-specific state', () => {
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;\s*searchGenerationRef\.current \+= 1;\s*pageGenerationRef\.current \+= 1;\s*mutationGenerationRef\.current \+= 1;\s*exportGenerationRef\.current \+= 1;/);
  assert.match(source, /searchGenerationRef\.current \+= 1;\s*pageGenerationRef\.current \+= 1;\s*mutationGenerationRef\.current \+= 1;\s*exportGenerationRef\.current \+= 1;\s*setSearchResult\(null\);/);
});

test('Verbatim list load uses committed filter arguments and is not invalidated by editing unapplied filter inputs', () => {
  assert.ok(source.includes('const isCurrent = () => mountedRef.current && activeBotIdRef.current === id && loadGenerationRef.current === requestId;'));
});

test('Verbatim filter/list refresh invalidates pagination without letting unapplied query edits reopen pagination', () => {
  assert.ok(source.includes('pageGenerationRef.current += 1;\n    const isCurrent = () => mountedRef.current && activeBotIdRef.current === id && loadGenerationRef.current === requestId;'));
  assert.match(source, /searchGenerationRef\.current \+= 1;\s*pageGenerationRef\.current \+= 1;\s*setSearching\(false\);\s*setLoadingMore\(false\);\s*\}, \[query, wing, room\]\);/);
  assert.ok(!source.includes('setSearchResult(null);\n    setSearching(false);\n    setLoadingMore(false);\n  }, [query, wing, room]);'));
});
