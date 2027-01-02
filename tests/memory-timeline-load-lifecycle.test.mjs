import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryTimelineView.tsx', import.meta.url),
  'utf8',
);

test('Memory Timeline only applies the newest mounted bot load', () => {
  for (const marker of [
    'const loadGenerationRef = useRef(0);',
    'const requestId = ++loadGenerationRef.current;',
    'const isCurrent = () => mountedRef.current && activeBotIdRef.current === id && loadGenerationRef.current === requestId;',
    'if (!mountedRef.current || activeBotIdRef.current !== id) return;',
    'activeBotIdRef.current = activeBot?.id ?? null;',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setEvents(buildTimelineEvents({ entries, blocks, versionsByBlock, runs }));',
    "if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memory.timeline.loadError')));",
    'if (isCurrent()) setLoading(false);',
  ]) assert.ok(source.includes(marker), 'missing timeline lifecycle guard: ' + marker);
});

test('Memory Timeline invalidates in-flight entry, block, consolidation, and history reads on unmount', () => {
  assert.ok(source.includes('const mountedRef = useRef(false);'));
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;/);
  assert.ok(source.includes('if (isCurrent() && Array.isArray(list)) versionsByBlock[block.label] = list;'));
});
