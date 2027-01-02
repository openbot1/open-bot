import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryV10View.tsx', import.meta.url),
  'utf8',
);

test('Memory v10 aggregate load is last-request-wins for the current bot', () => {
  for (const marker of [
    'const loadGenerationRef = useRef(0);',
    'const requestId = ++loadGenerationRef.current;',
    'activeBotIdRef.current === id && loadGenerationRef.current === requestId',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setLoading(false);',
  ]) assert.ok(source.includes(marker), 'missing Memory v10 load guard: ' + marker);
});

test('Memory v10 recall results are scoped to bot, query, and as-of filter', () => {
  assert.ok(source.includes('const recallGenerationRef = useRef(0);'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && recallQueryRef.current.trim() === targetQuery && recallAsOfRef.current.trim() === targetAsOf && recallGenerationRef.current === requestId'));
  assert.ok(source.includes("if (isCurrent() && searchingRef.current === 'recall')"));
  assert.match(source, /recallGenerationRef\.current \+= 1;[\s\S]*setRecallHits\(\[\]\);\s*\}, \[recallQuery, recallAsOf\]\);/);
});

test('Memory v10 timeline results are scoped to bot and subject', () => {
  assert.ok(source.includes('const timelineGenerationRef = useRef(0);'));
  assert.ok(source.includes('activeBotIdRef.current === targetBotId && timelineSubjectRef.current.trim() === targetSubject && timelineGenerationRef.current === requestId'));
  assert.ok(source.includes('if (isCurrent()) setTimeline(entries);'));
});

test('Memory v10 quarantine and rollback completions are scoped to current bot/action', () => {
  assert.ok(source.includes('const actionGenerationRef = useRef<Record<string, number>>({});'));
  assert.ok(source.includes('const beginAction = (key: string, targetBotId: string) => {'));
  assert.ok(source.includes('const isCurrent = beginAction(`quarantine:${id}`, targetBotId);'));
  assert.ok(source.includes('const isCurrent = beginAction(`rollback:${blockId}`, targetBotId);'));
  assert.ok(source.includes('actionGenerationRef.current[key] === requestId'));
  assert.ok(source.includes('if (isCurrent()) setError(redactErrorMessage(err, t(\'common.error\', { message: t(\'memoryV10.statsTitle\') })));'));
});

test('Memory v10 recall and timeline completion only clear their own visible searching status', () => {
  assert.ok(source.includes("if (isCurrent() && searchingRef.current === 'recall')"));
  assert.ok(source.includes("if (isCurrent() && searchingRef.current === 'timeline')"));
});

test('Memory v10 independent quarantine and rollback actions do not invalidate each other or clear a newer status', () => {
  assert.ok(source.includes('if (isCurrent() && searchingRef.current === statusKey)'));
  assert.equal((source.match(/actionGenerationRef\.current\[key\] === requestId/g) ?? []).length, 1);
});

test('Memory v10 invalidates every outstanding request when unmounted or bot changes', () => {
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;\s*recallGenerationRef\.current \+= 1;\s*timelineGenerationRef\.current \+= 1;\s*invalidateActions\(\);/);
  assert.match(source, /recallGenerationRef\.current \+= 1;\s*timelineGenerationRef\.current \+= 1;\s*invalidateActions\(\);\s*searchingRef\.current = '';\s*setSearching\(''\);/);
});

test('Memory v10 loader follows the effective bot selection consistently', () => {
  assert.ok(source.includes('void load(activeBot?.id ?? null);'));
  assert.ok(source.includes('}, [activeBot?.id]);'));
  assert.ok(source.includes('onClick={() => void load(activeBot?.id ?? null)}'));
});
