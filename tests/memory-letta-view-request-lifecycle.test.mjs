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

test('Memory Letta block/proposal/Sleep mutations are owned by initiating bot and request', () => {
  for (const marker of [
    'const mutationGenerationRef = useRef(0);',
    'activeBotIdRef.current === targetBotId && mutationGenerationRef.current === requestId',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setSleepRunning(false);',
    "if (isCurrent()) setError(redactMemoryErrorMessage(e, t('memoryLetta.saveError')));",
  ]) assert.ok(source.includes(marker), 'missing Memory Letta mutation guard: ' + marker);
});

test('Memory Letta invalidates all operations on unmount and bot change', () => {
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;\s*recallGenerationRef\.current \+= 1;\s*archivalGenerationRef\.current \+= 1;\s*mutationGenerationRef\.current \+= 1;\s*exportGenerationRef\.current \+= 1;/);
  assert.match(source, /recallGenerationRef\.current \+= 1;\s*archivalGenerationRef\.current \+= 1;\s*mutationGenerationRef\.current \+= 1;\s*exportGenerationRef\.current \+= 1;\s*setRecallHits\(\[\]\);\s*setArchivalHits\(\[\]\);/);
});
