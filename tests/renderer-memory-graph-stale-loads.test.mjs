import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/GraphView.tsx'),
  'utf8',
);

const HELPER = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/toolEventRedaction.ts'),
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

test('Memory Graph ignores stale bot/filter loads and does not clear the current loading state', () => {
  assert.match(SOURCE, /import \{ useEffect, useRef, useState \} from 'react';/);
  assert.match(SOURCE, /const loadRequestId = useRef\(0\);/);

  const loadStart = SOURCE.indexOf('const load = async (id: string | null) => {');
  const effectStart = SOURCE.indexOf('useEffect(() => {', loadStart);
  assert.notEqual(loadStart, -1, 'GraphView load callback remains present');
  assert.notEqual(effectStart, -1, 'GraphView load effect remains present');
  const load = SOURCE.slice(loadStart, effectStart);

  assert.match(load, /const requestId = \+\+loadRequestId\.current;/);
  const staleGuards = load.match(/if \(requestId !== loadRequestId\.current\) return;/g) ?? [];
  assert.equal(staleGuards.length, 2, 'stale success and failure responses must both be ignored');
  assert.match(load, /if \(requestId === loadRequestId\.current\) setLoading\(false\);/);

  const responseGuard = load.indexOf('if (requestId !== loadRequestId.current) return;');
  const firstStateWrite = load.indexOf('setFacts(factList)');
  assert.ok(responseGuard >= 0 && responseGuard < firstStateWrite, 'stale data must be rejected before any state writes');
});

test('Memory Graph invalidates pending loads when the active bot/filter effect is replaced or unmounted', () => {
  assert.match(
    SOURCE,
    /return \(\) => \{\s*loadRequestId\.current \+= 1;\s*\};/,
  );
  assert.match(SOURCE, /\}, \[botId, statusFilter\]\);/);
  assert.match(SOURCE, /const reload = \(\) => load\(botId\);/);
});

test('all Memory Graph exception messages are sanitized before renderer display', () => {
  assert.ok(SOURCE.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  const fallbacks = [
    ['memoryGraph.loadError', 1],
    ['memoryGraph.searchError', 1],
    ['memoryGraph.quarantineError', 1],
    ['memoryGraph.deleteError', 1],
    ['memoryGraph.historyError', 1],
    ['memoryGraph.shareError', 1],
    ['memoryGraph.sleepError', 2],
  ];
  for (const [fallback, count] of fallbacks) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(SOURCE.split(expected).length - 1, count, `${fallback} paths are sanitized`);
  }
  assert.equal((SOURCE.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 8);
  assert.doesNotMatch(SOURCE, /setError\(e instanceof Error \? e\.message/);
  const messages = [
    'Memory graph query failed: Bearer INLINE_GRAPH_TOKEN',
    'Graph export denied api_key=INLINE_GRAPH_KEY',
    'https://user:INLINE_GRAPH_PASSWORD@graph.example/query',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_GRAPH_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The memory graph could not be refreshed. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
