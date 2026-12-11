import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryBlocksView.tsx', import.meta.url),
  'utf8',
);

test('MemoryBlocks mutations share one synchronous action lock and a bot-scoped generation', () => {
  assert.match(source, /const actionInFlight = useRef\(false\)/);
  assert.match(source, /const actionGeneration = useRef\(0\)/);
  assert.match(source, /const beginAction = \(label: string\): \{ requestId: number; botId: string \} \| null =>/);
  assert.match(source, /const isCurrentAction = \(action: \{ requestId: number; botId: string \}\)/);
  assert.match(source, /const finishAction = \(requestId: number\) =>/);
});

test('all memory block mutation/export/import/consolidate handlers use the shared lock', () => {
  const names = ['create','saveEdit','remove','toggleAttach','share','toggleReadOnly','exportAll','importAll','runConsolidate'];
  for (const name of names) {
    const start = source.indexOf(`const ${name} = async`);
    assert.ok(start >= 0, `expected ${name}`);
    const next = source.indexOf('\n  const ', start + 10);
    const end = next < 0 ? source.indexOf('\n\n  return (', start) : next;
    const handler = source.slice(start, end);
    assert.match(handler, /beginAction\(/);
    assert.match(handler, /finishAction\(action\.requestId\)/);
  }
});

test('late mutation successes, errors and destructive confirmation cleanup are bot/mount scoped', () => {
  assert.match(source, /if \(isCurrentAction\(action\)\) setError/);
  assert.match(source, /if \(!isCurrentAction\(action\)\) return;/);
  assert.match(source, /if \(isCurrentAction\(action\)\) setConfirmDeleteId\(''\)/);
});

test('all MemoryBlocks mutation controls share the busy state', () => {
  assert.match(source, /const \[actionBusy, setActionBusy\] = useState<string \| null>\(null\)/);
  assert.equal((source.match(/disabled=\{actionBusy !== null \|\| !activeBot\}/g) || []).length, 3);
  assert.match(source, /disabled=\{actionBusy !== null \|\| newLabel\.trim\(\) === ''\}/);
  assert.equal((source.match(/busy=\{actionBusy !== null\}/g) || []).length, 2);
  assert.match(source, /disabled=\{props\.busy\}/);
  assert.match(source, /disabled=\{props\.busy \|\| props\.shareTargetId === ''\}/);
});

test('MemoryBlocks import/share/consolidation refresh finishes before the mutation lock is released', () => {
  assert.match(source, /const refresh = async \(\) => \{\s*setNotice\(''\);\s*await load\(activeBot\?\.id \?\? null\);/);
  assert.equal((source.match(/await refresh\(\);/g) || []).length, 3);
});

test('MemoryBlocks controls in both attached and detached rows receive the shared busy state', () => {
  assert.equal((source.match(/busy=\{actionBusy !== null\}/g) || []).length, 2);
  assert.equal((source.match(/disabled=\{props\.busy\}/g) || []).length, 6);
  assert.equal((source.match(/disabled=\{props\.busy \|\|/g) || []).length, 3);
});
