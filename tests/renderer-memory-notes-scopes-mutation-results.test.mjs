import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryNotesView.tsx', import.meta.url),
  'utf8',
);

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
