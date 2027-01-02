import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryV3View.tsx', import.meta.url),
  'utf8',
);

test('Memory v3 conflict loads are scoped to the currently selected bot', () => {
  for (const marker of [
    'const conflictsGenerationRef = useRef(0);',
    'const requestId = ++conflictsGenerationRef.current;',
    'activeBotIdRef.current === id && conflictsGenerationRef.current === requestId',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setLoading(false);',
  ]) assert.ok(source.includes(marker), 'missing Memory v3 conflict guard: ' + marker);
});

test('Memory v3 contradiction searches are scoped to bot and all four date-window inputs', () => {
  assert.ok(source.includes('const windowFilterKeyRef = useRef(windowFilterKey);'));
  assert.ok(source.includes('const requestId = ++searchGenerationRef.current;'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && windowFilterKeyRef.current === targetWindowKey && searchGenerationRef.current === requestId'));
  assert.ok(source.includes('if (isCurrent()) setSearching(false);'));
  assert.match(source, /searchGenerationRef\.current \+= 1;\s*setSearching\(false\);\s*setContradictions\(null\);\s*\}, \[windowFilterKey\]\);/);
});

test('Memory v3 block history is scoped to the selected bot and label', () => {
  assert.ok(source.includes('const historyGenerationRef = useRef(0);'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && blockLabelRef.current.trim() === targetBlockLabel && historyGenerationRef.current === requestId'));
  assert.ok(source.includes('if (isCurrent()) setError(redactMemoryErrorMessage(e, t(\'memory.v3.loadError\')));'));
  assert.match(source, /historyGenerationRef\.current \+= 1;\s*setVersions\(null\);\s*\}, \[blockLabel\]\);/);
});

test('Memory v3 invalidates all outstanding read generations on unmount', () => {
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*conflictsGenerationRef\.current \+= 1;\s*searchGenerationRef\.current \+= 1;\s*historyGenerationRef\.current \+= 1;/);
});

test('Memory v3 resolution and restore completions cannot update a different bot selection', () => {
  assert.ok(source.includes('const resolveGenerationRef = useRef(0);'));
  assert.ok(source.includes('const restoreGenerationRef = useRef(0);'));
  assert.ok(source.includes('const requestId = ++resolveGenerationRef.current;'));
  assert.ok(source.includes('const requestId = ++restoreGenerationRef.current;'));
  assert.ok(source.includes('if (!isCurrent()) return;'));
  assert.ok(source.includes("if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memory.v3.resolveError')));"));
  assert.ok(source.includes("if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memory.v3.restoreError')));"));
});
