import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryV2View.tsx', import.meta.url),
  'utf8',
);

const helperSource = readFileSync(
  new URL('../apps/desktop/src/renderer/components/toolEventRedaction.ts', import.meta.url),
  'utf8',
);
const compiledHelper = ts.transpileModule(helperSource, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiledHelper).toString('base64')}`;
const { redactToolEventValue, REDACTED_TOOL_EVENT_VALUE } = await import(helperUrl);

test('Memory V2 dashboard reads only apply to the latest request for the active bot', () => {
  const start = source.indexOf('  const load = async');
  const end = source.indexOf('\n\n  useEffect(() => {', start);
  assert.ok(start >= 0 && end > start, 'the dashboard load function must exist');
  const load = source.slice(start, end);

  assert.match(source, /const activeBotIdRef = useRef<string \| null>\(activeBot\?\.id \?\? null\)/);
  assert.match(source, /activeBotIdRef\.current = activeBot\?\.id \?\? null/);
  assert.match(load, /const requestId = \+\+loadRequestRef\.current/);
  assert.match(load, /mountedRef\.current &&\s*activeBotIdRef\.current === id &&\s*loadRequestRef\.current === requestId/);
  assert.match(load, /if \(!isCurrent\(\)\) return;/);
  assert.match(load, /if \(isCurrent\(\)\) setLoading\(false\)/);
  assert.match(load, /getMemoryV2Graph[\s\S]*getMemoryV2Sleep[\s\S]*getMemoryV2Provenance/);
});

test('Memory V2 search responses and failures are scoped to the request bot and generation', () => {
  const start = source.indexOf('  const runSearch = async');
  const end = source.indexOf('\n\n  const toggleSleep', start);
  assert.ok(start >= 0 && end > start, 'the search handler must exist');
  const search = source.slice(start, end);

  assert.match(search, /const requestedBotId = activeBot\.id/);
  assert.match(search, /const requestId = \+\+searchRequestRef\.current/);
  assert.match(search, /activeBotIdRef\.current === requestedBotId/);
  assert.match(search, /searchRequestRef\.current === requestId/);
  assert.match(search, /if \(!isCurrent\(\)\) return;/);
  assert.match(search, /if \(isCurrent\(\)\) setSearching\(false\)/);
});

test('Memory V2 sleep configuration and run results cannot update a different bot', () => {
  const toggleStart = source.indexOf('  const toggleSleep = async');
  const runStart = source.indexOf('  const runSleepNow = async', toggleStart);
  const end = source.indexOf('\n\n  if (!activeBot)', runStart);
  assert.ok(toggleStart >= 0 && runStart > toggleStart && end > runStart, 'sleep handlers must exist');
  const handlers = source.slice(toggleStart, end);

  assert.match(handlers, /sleepToggleRequestRef\.current === requestId/);
  assert.match(handlers, /sleepRunRequestRef\.current === requestId/);
  assert.match(handlers, /activeBotIdRef\.current === requestedBotId/g);
  assert.match(handlers, /if \(!isCurrent\(\)\) return;/g);
});

test('changing bots clears prior Memory V2 results and invalidates pending operations', () => {
  const start = source.indexOf('  useEffect(() => {\n    searchRequestRef.current += 1;');
  const end = source.indexOf('\n  }, [activeBot?.id]);', start);
  assert.ok(start >= 0 && end > start, 'the active-bot effect must exist');
  const effect = source.slice(start, end);

  for (const fragment of [
    'searchRequestRef.current += 1;',
    'sleepToggleRequestRef.current += 1;',
    'sleepRunRequestRef.current += 1;',
    'setGraph(null);',
    'setSleep(null);',
    'setProvenance(null);',
    'setSearch(null);',
    'setSearching(false);',
    'void load(activeBot?.id ?? null);',
  ]) assert.ok(effect.includes(fragment), `bot-change effect must include ${fragment}`);
});

test('unmount invalidates dashboard, search and sleep work', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(
    source,
    /return \(\) => \{\s*mountedRef\.current = false;\s*loadRequestRef\.current \+= 1;\s*searchRequestRef\.current \+= 1;\s*sleepToggleRequestRef\.current \+= 1;\s*sleepRunRequestRef\.current \+= 1;/,
  );
});

test('Memory V2 load/search/save errors are sanitized without weakening stale-request guards', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  for (const [fallback, count] of [['memoryV2.loadError', 1], ['memoryV2.searchError', 1], ['memoryV2.saveError', 2]]) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(source.split(expected).length - 1, count, `${fallback} uses display-only redaction`);
  }
  assert.equal((source.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 4);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
  assert.match(source, /if \(!isCurrent\(\)\) return;/);
  const messages = [
    'Memory V2 query failed: Bearer INLINE_MEMORY_V2_TOKEN',
    'Sleep action rejected api_key=INLINE_MEMORY_V2_KEY',
    'https://user:INLINE_MEMORY_V2_PASSWORD@memory.example/sleep',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_MEMORY_V2_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'Memory V2 could not be refreshed. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
