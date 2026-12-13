import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryV10View.tsx', import.meta.url),
  'utf8',
);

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

test('Memory V10 recall results are scoped to the initiating bot', () => {
  assert.match(source, /const recallRequestGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== recallRequestGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
});

test('Memory V10 timeline results are scoped to the initiating bot', () => {
  assert.match(source, /const timelineRequestGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== timelineRequestGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
});

test('Memory V10 quarantine and rollback results cannot publish stale notices or refresh old-bot data', () => {
  assert.match(source, /const quarantineRequestGeneration = useRef\(0\)/);
  assert.match(source, /const rollbackRequestGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== quarantineRequestGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /requestId !== rollbackRequestGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /await load\(requestBotId\)/);
});

test('Memory V10 invalidates pending actions and clears old-bot search UI on bot change', () => {
  assert.match(source, /recallRequestGeneration\.current \+= 1/);
  assert.match(source, /timelineRequestGeneration\.current \+= 1/);
  assert.match(source, /quarantineRequestGeneration\.current \+= 1/);
  assert.match(source, /rollbackRequestGeneration\.current \+= 1/);
  assert.match(source, /setRecallHits\(\[\]\);\s*setTimeline\(\[\]\);\s*setSearching\(''\)/);
});

test('Memory V10 load/recall/timeline/quarantine/rollback errors are sanitized before display', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal(
    (source.match(/setError\(String\(redactToolEventValue\(err instanceof Error \? err\.message : String\(err\)\)\)\);/g) ?? []).length,
    5,
    'all five exception paths sanitize the string message before display',
  );
  assert.doesNotMatch(source, /setError\(\(err as Error\)\.message/);
  assert.match(source, /requestId !== loadGeneration\.current \|\| id !== activeBotIdRef\.current/);
  assert.match(source, /requestId !== recallRequestGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /requestId !== timelineRequestGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /requestId !== quarantineRequestGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /requestId !== rollbackRequestGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
  const messages = [
    'Memory V10 recall failed: Bearer INLINE_V10_TOKEN',
    'Quarantine action rejected api_key=INLINE_V10_KEY',
    'https://user:INLINE_V10_PASSWORD@memory.example/rollback',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_V10_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The memory timeline could not be loaded. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
