import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryNotesView.tsx', import.meta.url),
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

test('Memory Notes create/link/revisit results cannot publish into a different bot or selected note', () => {
  assert.match(source, /const createMutationGeneration = useRef\(0\)/);
  assert.match(source, /const linkMutationGeneration = useRef\(0\)/);
  assert.match(source, /const revisitMutationGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== createMutationGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /requestNoteId !== selectedIdRef\.current/);
});

test('Memory Notes delete/restore and conflict actions are scoped to the initiating bot', () => {
  assert.match(source, /const deleteMutationGeneration = useRef\(0\)/);
  assert.match(source, /const restoreMutationGeneration = useRef\(0\)/);
  assert.match(source, /const conflictMutationGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== deleteMutationGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /requestId !== restoreMutationGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
  assert.match(source, /requestId !== conflictMutationGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
});

test('Memory Notes import completion is scoped to the initiating bot', () => {
  assert.match(source, /const importMutationGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== importMutationGeneration\.current \|\| requestBotId !== activeBotIdRef\.current/);
});

test('Memory Notes invalidates pending mutation completions when selection scope changes', () => {
  assert.match(source, /createMutationGeneration\.current \+= 1/);
  assert.match(source, /linkMutationGeneration\.current \+= 1/);
  assert.match(source, /revisitMutationGeneration\.current \+= 1/);
  assert.match(source, /deleteMutationGeneration\.current \+= 1/);
  assert.match(source, /restoreMutationGeneration\.current \+= 1/);
  assert.match(source, /conflictMutationGeneration\.current \+= 1/);
  assert.match(source, /importMutationGeneration\.current \+= 1/);
});

test('all Memory Notes async exception messages are sanitized before visible error state', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  const expected = "setError(String(redactToolEventValue(e instanceof Error ? e.message : t('notes.loadError'))));";
  assert.equal(source.split(expected).length - 1, 16, 'all load/mutation/restore/import errors use display-only redaction');
  assert.equal((source.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 16);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
  for (const guard of [
    'createMutationGeneration',
    'linkMutationGeneration',
    'revisitMutationGeneration',
    'deleteMutationGeneration',
    'restoreMutationGeneration',
    'conflictMutationGeneration',
    'importMutationGeneration',
  ]) {
    assert.ok(source.includes(`const ${guard} = useRef(0)`), `${guard} remains`);
  }
  const messages = [
    'Memory Notes mutation failed: Bearer INLINE_NOTES_TOKEN',
    'Memory note import rejected api_key=INLINE_NOTES_KEY',
    'https://user:INLINE_NOTES_PASSWORD@notes.example/import',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_NOTES_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The memory note could not be updated. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
