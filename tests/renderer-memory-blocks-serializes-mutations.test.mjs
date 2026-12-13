import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryBlocksView.tsx', import.meta.url),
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

test('MemoryBlocks error messages are redacted before renderer display', () => {
  assert.ok(SOURCE.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  const fallbacks = [
    ['memoryBlock.loadError', 1],
    ['memoryBlock.createError', 1],
    ['memoryBlock.saveError', 4],
    ['memoryBlock.deleteError', 1],
    ['memoryBlock.exportError', 1],
    ['memoryBlock.importError', 1],
    ['memoryBlock.consolidateError', 1],
  ];
  for (const [fallback, count] of fallbacks) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(SOURCE.split(expected).length - 1, count, `${fallback} paths use display-only redaction`);
  }
  assert.equal((SOURCE.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 10);
  assert.doesNotMatch(SOURCE, /setError\(e instanceof Error \? e\.message/);
  const messages = [
    'Memory block create failed: Bearer INLINE_BLOCK_TOKEN',
    'Memory block export rejected api_key=INLINE_BLOCK_KEY',
    'https://user:INLINE_BLOCK_PASSWORD@memory.example/blocks',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_BLOCK_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The memory block could not be saved. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
