import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryNotesView.tsx', import.meta.url),
  'utf8',
);

test('Memory Notes aggregate list/conflict load is mounted-only and scoped to bot/orphan filter', () => {
  for (const marker of [
    'const loadGenerationRef = useRef(0);',
    'const requestId = ++loadGenerationRef.current;',
    'selectedBotIdRef.current === id && orphansOnlyRef.current === targetOrphansOnly && loadGenerationRef.current === requestId',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setLoading(false);',
  ]) assert.ok(source.includes(marker), 'missing Memory Notes list guard: ' + marker);
});

test('Memory Notes search and selected-note detail are scoped to exact query and note selection', () => {
  assert.ok(source.includes('const searchGenerationRef = useRef(0);'));
  assert.ok(source.includes('selectedBotIdRef.current === targetBotId && queryRef.current.trim() === targetQuery && searchGenerationRef.current === requestId'));
  assert.ok(source.includes('const detailGenerationRef = useRef(0);'));
  assert.ok(source.includes('selectedNoteIdRef.current === id && detailGenerationRef.current === requestId'));
  assert.ok(source.includes('if (isCurrent()) setSelected(detail);'));
});

test('Memory Notes suggestions/graph/timeline/benchmark requests cannot update another selection or detached view', () => {
  for (const marker of [
    'const suggestionsGenerationRef = useRef(0);',
    'selectedNoteIdRef.current === targetNoteId && suggestionsGenerationRef.current === requestId',
    'const graphGenerationRef = useRef(0);',
    'const timelineGenerationRef = useRef(0);',
    'const benchmarkGenerationRef = useRef(0);',
    'if (isCurrent()) setBenchRunning(false);',
  ]) assert.ok(source.includes(marker), 'missing Memory Notes request guard: ' + marker);
});

test('Memory Notes invalidates read requests on unmount and bot/filter changes', () => {
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;\s*searchGenerationRef\.current \+= 1;\s*detailGenerationRef\.current \+= 1;\s*suggestionsGenerationRef\.current \+= 1;\s*graphGenerationRef\.current \+= 1;\s*timelineGenerationRef\.current \+= 1;\s*benchmarkGenerationRef\.current \+= 1;/);
  assert.match(source, /searchGenerationRef\.current \+= 1;\s*detailGenerationRef\.current \+= 1;\s*suggestionsGenerationRef\.current \+= 1;\s*graphGenerationRef\.current \+= 1;\s*timelineGenerationRef\.current \+= 1;\s*setSearchHits\(null\);/);
});

test('Memory Notes closing graph/timeline invalidates an in-flight open request', () => {
  assert.match(source, /if \(showGraph\) \{\s*graphGenerationRef\.current \+= 1;\s*setShowGraph\(false\);/);
  assert.match(source, /if \(showTimeline\) \{\s*timelineGenerationRef\.current \+= 1;\s*setShowTimeline\(false\);/);
});
