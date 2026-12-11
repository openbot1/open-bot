import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryNotesView.tsx', import.meta.url),
  'utf8',
);

test('Memory Notes state-changing operations share one synchronous mutation lock', () => {
  assert.match(source, /const mutationInFlight = useRef\(false\)/);
  assert.match(source, /const mutationGeneration = useRef\(0\)/);
  assert.match(source, /const beginMutation = \(label: string, targetBotId: string\): number \| null =>/);
  assert.match(source, /activeBotIdRef\.current !== targetBotId/);
  const names = ['doCreate','doAddLink','doRevisit','doDelete','doRestore','doResolveConflict','doDismissConflict','doImport'];
  for (const name of names) {
    const start = source.indexOf(`const ${name} = async`);
    assert.ok(start >= 0, `expected ${name}`);
    const next = source.indexOf('\n  const ', start + 10);
    const handler = source.slice(start, next < 0 ? source.length : next);
    assert.match(handler, /beginMutation\(/);
    assert.match(handler, /finishMutation\(requestId\)/);
    assert.match(handler, /isCurrentMutation\(requestId, targetBotId\)/);
  }
});

test('Memory Notes mutation results/errors are scoped to the initiating bot and mounted view', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(source, /const isCurrentMutation = \(requestId: number, targetBotId: string\): boolean =>/);
  assert.match(source, /mountedRef\.current = false;\s*mutationGeneration\.current \+= 1;\s*mutationInFlight\.current = false;\s*mutationOwner\.current = null;/);
  assert.match(source, /if \(isCurrentMutation\(requestId, targetBotId\)\) \{\s*setError/);
});

test('note-specific follow-up detail refresh does not switch selection after the user picks another note', () => {
  assert.match(source, /if \(selectedIdRef\.current === targetNoteId\) await doSelect\(targetNoteId\)/);
  assert.match(source, /if \(selectedIdRef\.current === id\) \{/);
});

test('all Memory Notes mutation controls use the shared busy state', () => {
  assert.match(source, /disabled=\{mutationBusy !== null \|\| !botId\}/);
  assert.match(source, /disabled=\{mutationBusy !== null \|\| newTitle\.trim\(\) === '' \|\| newBody\.trim\(\) === ''\}/);
  assert.match(source, /disabled=\{mutationBusy !== null\}/);
});

test('parent read-generation guards and unique guarded detail selector remain intact', () => {
  for (const name of ['loadGeneration','searchGeneration','detailGeneration','graphGeneration','timelineGeneration']) {
    assert.match(source, new RegExp(`const ${name} = useRef\\(0\\)`));
  }
  assert.equal((source.match(/const doSelect = async/g) || []).length, 1);
});

test('Memory Notes keeps the mutation lock owned until its IPC finally block after bot changes', () => {
  assert.match(source, /const mutationOwner = useRef<number \| null>\(null\)/);
  assert.match(source, /mutationOwner\.current = requestId/);
  assert.match(source, /if \(mutationOwner\.current !== requestId\) return;/);
  assert.match(source, /mutationGeneration\.current \+= 1;\s*\}, \[botId\]\);/);
  assert.match(source, /mutationOwner\.current = null;\s*mutationInFlight\.current = false;/);
});

test('Memory Notes form fields and all mutation controls disable while shared lock is active', () => {
  assert.match(source, /disabled=\{mutationBusy !== null \|\| !botId\}/);
  assert.match(source, /disabled=\{mutationBusy !== null \|\| !botId \|\| newTitle\.trim\(\) === '' \|\| newBody\.trim\(\) === ''\}/);
  assert.match(source, /disabled=\{mutationBusy !== null \|\| revisitText\.trim\(\) === ''\}/);
  assert.match(source, /disabled=\{mutationBusy !== null\} onChange=/);
  assert.ok((source.match(/disabled=\{mutationBusy !== null\}/g) || []).length >= 10);
});
