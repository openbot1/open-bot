import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/GraphView.tsx', import.meta.url),
  'utf8',
);

test('Memory Graph list refreshes are last-request-wins', () => {
  assert.ok(source.includes('const loadGenerationRef = useRef(0);'));
  assert.ok(source.includes('const requestedBotIdRef = useRef<string | null>(botId);'));
  assert.ok(source.includes('requestedBotIdRef.current = botId;'));
  assert.ok(source.includes('const requestId = ++loadGenerationRef.current;'));
  assert.ok(source.includes('const isCurrent = () => mountedRef.current && requestedBotIdRef.current === id && loadGenerationRef.current === requestId;'));
  assert.ok(source.includes('if (!mountedRef.current || requestedBotIdRef.current !== id) return;'));
  assert.ok(source.includes('if (!isCurrent()) return;'));
  assert.ok(source.includes('if (isCurrent()) setError(redactMemoryErrorMessage(e, t(\'memoryGraph.loadError\')));'));
  assert.ok(source.includes('if (isCurrent()) setLoading(false);'));
});

test('Memory Graph invalidates pending list reads when bot selection changes or the view unmounts', () => {
  assert.ok(source.includes('const mountedRef = useRef(false);'));
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;/);
  assert.match(source, /\}, \[botId, statusFilter\]\);/);
});

test('Memory Graph search and history responses belong to the current bot/request', () => {
  assert.ok(source.includes('const searchGenerationRef = useRef(0);'));
  assert.ok(source.includes('const historyGenerationRef = useRef(0);'));
  assert.ok(source.includes('requestedBotIdRef.current === targetBotId && searchQueryRef.current.trim() === targetQuery && searchGenerationRef.current === requestId'));
  assert.ok(source.includes('requestedBotIdRef.current === targetBotId && historyGenerationRef.current === requestId'));
  assert.ok(source.includes('historyGenerationRef.current += 1;\n                  setHistory(null);'));
});

test('Memory Graph mutation completions cannot report into a different selected bot', () => {
  for (const marker of [
    'if (!mountedRef.current || !targetBotId) return;',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setError(redactMemoryErrorMessage(e, t(\'memoryGraph.quarantineError\')));',
    'if (isCurrent()) setError(redactMemoryErrorMessage(e, t(\'memoryGraph.deleteError\')));',
    'if (isCurrent()) setError(redactMemoryErrorMessage(e, t(\'memoryGraph.shareError\')));',
    'if (isCurrent()) setError(redactMemoryErrorMessage(e, t(\'memoryGraph.sleepError\')));',
  ]) assert.ok(source.includes(marker), 'missing Memory Graph action guard: ' + marker);
});
