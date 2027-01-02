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

test('Memory Letta recall and archival results are scoped to exact bot/query requests', () => {
  assert.ok(source.includes('const recallGenerationRef = useRef(0);'));
  assert.ok(source.includes('const archivalGenerationRef = useRef(0);'));
  assert.ok(source.includes('const [recallSearching, setRecallSearching] = useState(false);'));
  assert.ok(source.includes('const [archivalSearching, setArchivalSearching] = useState(false);'));
  assert.ok(source.includes('disabled={recallSearching}'));
  assert.ok(source.includes('disabled={archivalSearching}'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && recallQueryRef.current.trim() === targetQuery && recallGenerationRef.current === requestId'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && archivalQueryRef.current.trim() === targetQuery && archivalGenerationRef.current === requestId'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && archivalQueryRef.current.trim() === targetQuery && archivalGenerationRef.current === requestId'));
  assert.ok(source.includes('if (isCurrent()) setRecallHits(hits);'));
  assert.ok(source.includes('if (isCurrent()) setSearching(\'\');'));
});

test('Memory Letta block/proposal/Sleep mutations are owned by initiating bot and request', () => {
  for (const marker of [
    'const mutationGenerationRef = useRef(0);',
    'activeBotIdRef.current === targetBotId && mutationGenerationRef.current === requestId',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setSleepRunning(false);',
    'if (isCurrent()) setError(redactMemoryErrorMessage(e, t(\'memoryLetta.saveError\')));',
  ]) assert.ok(source.includes(marker), 'missing Memory Letta mutation guard: ' + marker);
});

test('Memory Letta resets bot-specific UI and invalidates pending requests on unmount/bot change', () => {
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;\s*searchGenerationRef\.current \+= 1;\s*mutationGenerationRef\.current \+= 1;\s*exportGenerationRef\.current \+= 1;/);
  assert.match(source, /searchGenerationRef\.current \+= 1;\s*mutationGenerationRef\.current \+= 1;\s*exportGenerationRef\.current \+= 1;\s*setRecallHits\(\[\]\);\s*setArchivalHits\(\[\]\);/);
});
