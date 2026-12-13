import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryView.tsx', import.meta.url),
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

test('Memory view ignores stale results from bot changes and overlapping search queries', () => {
  assert.match(source, /const activeBotIdRef = useRef\(activeBot\?\.id \?\? null\)/);
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadGeneration\.current/);
  assert.match(source, /requestId !== loadGeneration\.current \|\| id !== activeBotIdRef\.current/);
  assert.match(source, /requestId === loadGeneration\.current && id === activeBotIdRef\.current/);
  assert.match(source, /query: q\.trim\(\)/);
});

test('Memory view invalidates pending reads on bot change and unmount', () => {
  assert.match(
    source,
    /return \(\) => \{\s*loadGeneration\.current \+= 1;\s*\};[\s\S]*\}, \[activeBot\?\.id\]\);/,
  );
});

test('Memory view search uses the same generation-guarded load path', () => {
  assert.match(source, /const search = \(\) => \{\s*setNotice\(''\);\s*void load\(activeBot\?\.id \?\? null, query\);\s*\};/);
});

test('Memory view load/save/delete/export exception messages are sanitized before display', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  for (const fallback of ['memory.loadError', 'memory.saveError', 'memory.deleteError', 'memory.exportError']) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(source.split(expected).length - 1, 1, `${fallback} uses display-only redaction`);
  }
  assert.equal((source.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 4);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
  const messages = [
    'Memory request failed: Bearer INLINE_MEMORY_TOKEN',
    'Memory save rejected api_key=INLINE_MEMORY_KEY',
    'https://user:INLINE_MEMORY_PASSWORD@memory.example/export',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_MEMORY_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The memory could not be loaded. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
