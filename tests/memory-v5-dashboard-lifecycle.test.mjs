import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryV5View.tsx', import.meta.url),
  'utf8',
);

test('Memory v5 health loads are scoped to the current mounted bot', () => {
  for (const marker of [
    'const healthGenerationRef = useRef(0);',
    'const requestId = ++healthGenerationRef.current;',
    'healthGenerationRef.current === requestId && activeBotIdRef.current === id',
    'if (!isCurrent()) return;',
    "if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memory.v5.loadError')));",
    'if (isCurrent()) setLoading(false);',
  ]) assert.ok(source.includes(marker), 'missing Memory v5 health guard: ' + marker);
});

test('Memory v5 invalidates health, consolidation, and bi-temporal work on unmount', () => {
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*healthGenerationRef\.current \+= 1;\s*consolidationGenerationRef\.current \+= 1;\s*queryGenerationRef\.current \+= 1;/);
});

test('Memory v5 query responses are scoped to both the bot and selected date', () => {
  assert.ok(source.includes('const targetBotId = activeBot.id;'));
  assert.ok(source.includes('const targetDate = atDate;'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && atDateRef.current === targetDate && queryGenerationRef.current === requestId'));
  assert.ok(source.includes('if (isCurrent()) setBiTemporalRows(rows);'));
  assert.match(source, /queryGenerationRef\.current \+= 1;\s*setQuerying\(false\);\s*setBiTemporalRows\(null\);\s*\}, \[atDate\]\);/);
});

test('Memory v5 consolidation completion cannot report into a different bot view', () => {
  assert.ok(source.includes('consolidationGenerationRef.current === requestId'));
  assert.ok(source.includes('if (!isCurrent()) return;'));
  assert.ok(source.includes('if (isCurrent()) setConsolidating(false);'));
});
