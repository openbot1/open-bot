import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VerbatimMemoryView.tsx', import.meta.url),
  'utf8',
);

function section(startMarker, endMarker, message) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, message);
  return source.slice(start, end);
}

const HELPER = readFileSync(
  new URL('../apps/desktop/src/renderer/components/toolEventRedaction.ts', import.meta.url),
  'utf8',
);
const compiledHelper = ts.transpileModule(HELPER, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiledHelper).toString('base64')}`;
const { redactToolEventValue, REDACTED_TOOL_EVENT_VALUE } = await import(helperUrl);

test('Verbatim Memory list and stats loads apply only to the active bot and latest filter request', () => {
  const load = section('  const load = async', '\n\n  useEffect(() => {', 'the list load helper must exist');
  assert.match(source, /const activeBotIdRef = useRef<string \| null>\(activeBot\?\.id \?\? null\)/);
  assert.match(source, /activeBotIdRef\.current = activeBot\?\.id \?\? null/);
  assert.match(load, /const requestId = \+\+loadRequestRef\.current/);
  assert.match(load, /activeBotIdRef\.current === id/);
  assert.match(load, /loadRequestRef\.current === requestId/);
  assert.match(load, /if \(!isCurrent\(\)\) return;/);
  assert.match(load, /if \(isCurrent\(\)\) setLoading\(false\)/);
  assert.match(load, /getVerbatimMemoryStats[\s\S]*listVerbatimMemories/);
});

test('switching bots clears prior Verbatim Memory data and invalidates pending operations', () => {
  const effect = section(
    '  useEffect(() => {\n    searchRequestRef.current += 1;',
    '\n  }, [activeBot?.id]);',
    'the active-bot effect must exist',
  );
  for (const fragment of [
    'searchRequestRef.current += 1;',
    'loadMoreRequestRef.current += 1;',
    'deleteRequestsRef.current.clear();',
    'exportRequestRef.current += 1;',
    'backfillRequestRef.current += 1;',
    'consolidateRequestRef.current += 1;',
    'dedupRequestRef.current += 1;',
    'setStats(null);',
    'setRows([]);',
    'setTotal(0);',
    'setSearchResult(null);',
    'setConfirmDeleteId(\'\');',
    'setConsolidate(null);',
    'void load(activeBot?.id ?? null, wing, room);',
  ]) assert.ok(effect.includes(fragment), `bot-change effect must include ${fragment}`);
});

test('hybrid search invalidates stale list and pagination work and guards its response', () => {
  const search = section('  const runSearch = async', '\n\n  const clearSearch', 'search handler must exist');
  assert.match(search, /const requestedBotId = activeBot\.id/);
  assert.match(search, /const requestId = \+\+searchRequestRef\.current/);
  assert.match(search, /loadRequestRef\.current \+= 1/);
  assert.match(search, /loadMoreRequestRef\.current \+= 1/);
  assert.match(search, /activeBotIdRef\.current === requestedBotId/);
  assert.match(search, /searchRequestRef\.current === requestId/);
  assert.match(search, /if \(!isCurrent\(\)\) return;/);
  assert.match(search, /if \(isCurrent\(\)\) setSearching\(false\)/);
});

test('show-more pagination is tied to the current list generation and captured offset', () => {
  const more = section('  const loadMore = async', '\n\n  const deleteRecord', 'pagination handler must exist');
  assert.match(more, /const loadGeneration = loadRequestRef\.current/);
  assert.match(more, /const requestId = \+\+loadMoreRequestRef\.current/);
  assert.match(more, /const offset = rows\.length/);
  assert.match(more, /loadRequestRef\.current === loadGeneration/);
  assert.match(more, /loadMoreRequestRef\.current === requestId/);
  assert.match(more, /if \(!isCurrent\(\)\) return;/);
  assert.match(more, /if \(isCurrent\(\)\) setLoadingMore\(false\)/);
});

test('record deletion updates only the originating bot view and keeps concurrent row requests distinct', () => {
  const remove = section('  const deleteRecord = async', '\n\n  const exportAll', 'delete handler must exist');
  assert.match(remove, /const requestedBotId = activeBot\.id/);
  assert.match(remove, /const requestKey = `\$\{requestedBotId\}:\$\{id\}`/);
  assert.match(remove, /deleteRequestsRef\.current\.get\(requestKey\) === requestId/);
  assert.match(remove, /if \(!isCurrent\(\)\) return;/);
  assert.match(remove, /if \(deleteRequestsRef\.current\.get\(requestKey\) === requestId\) deleteRequestsRef\.current\.delete\(requestKey\)/);
});

test('backfill and consolidation results cannot leak into another bot', () => {
  const backfill = section('  const backfillAll = async', '\n\n  const runConsolidate', 'backfill handler must exist');
  const consolidate = section('  const runConsolidate = async', '\n\n  const applyDedup', 'consolidation handler must exist');

  assert.match(backfill, /backfillRequestRef\.current === requestId/);
  assert.match(backfill, /activeBotIdRef\.current === requestedBotId/);
  assert.match(backfill, /if \(!isCurrent\(\)\) return;/);
  assert.match(consolidate, /consolidateRequestRef\.current === requestId/);
  assert.match(consolidate, /activeBotIdRef\.current === requestedBotId/);
  assert.match(consolidate, /if \(!isCurrent\(\)\) return;/);
  assert.match(consolidate, /if \(isCurrent\(\)\) setConsolidating\(false\)/);
});

test('dedup response is bot-scoped and invalidates an older consolidation report', () => {
  const dedup = section('  const applyDedup = async', '\n\n  if (!activeBot)', 'dedup handler must exist');
  assert.match(dedup, /consolidateRequestRef\.current \+= 1/);
  assert.match(dedup, /dedupRequestRef\.current === requestId/);
  assert.match(dedup, /activeBotIdRef\.current === requestedBotId/);
  assert.match(dedup, /if \(!isCurrent\(\)\) return;/);
});

test('export completes the user-requested snapshot but suppresses stale success and error notices', () => {
  const exportSection = section('  const exportAll = async', '\n\n  const backfillAll', 'export handler must exist');
  assert.match(exportSection, /const requestedBotId = activeBot\.id/);
  assert.match(exportSection, /exportVerbatimMemories\(\{ botId: requestedBotId \}\)/);
  assert.match(exportSection, /a\.download = `verbatim-memories-\$\{requestedBotId\}\.json`/);
  assert.match(exportSection, /if \(isCurrent\(\)\) setNotice/);
  assert.match(exportSection, /if \(!isCurrent\(\)\) return;/);
});

test('unmount invalidates every pending Verbatim Memory request family', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  const cleanup = section(
    '    return () => {\n      mountedRef.current = false;',
    '\n    };\n  }, []);',
    'unmount cleanup must exist',
  );
  for (const fragment of [
    'loadRequestRef.current += 1;',
    'searchRequestRef.current += 1;',
    'loadMoreRequestRef.current += 1;',
    'deleteRequestsRef.current.clear();',
    'exportRequestRef.current += 1;',
    'backfillRequestRef.current += 1;',
    'consolidateRequestRef.current += 1;',
    'dedupRequestRef.current += 1;',
  ]) assert.ok(cleanup.includes(fragment), `unmount cleanup must include ${fragment}`);
});

test('Verbatim Memory exception messages are sanitized before visible error state', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  const fallbacks = [
    ['verbatim.loadError', 2],
    ['verbatim.searchError', 1],
    ['verbatim.deleteError', 1],
    ['verbatim.exportError', 1],
    ['verbatim.backfillError', 1],
    ['verbatim.consolidateError', 1],
    ['verbatim.dedupError', 1],
  ];
  for (const [fallback, count] of fallbacks) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(source.split(expected).length - 1, count, `${fallback} paths use display-only redaction`);
  }
  assert.equal((source.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 8);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
  const messages = [
    'Verbatim load failed: Bearer INLINE_VERBATIM_TOKEN',
    'Dedup denied api_key=INLINE_VERBATIM_KEY',
    'https://user:INLINE_VERBATIM_PASSWORD@verbatim.example/export',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_VERBATIM_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'Verbatim records could not be loaded. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
