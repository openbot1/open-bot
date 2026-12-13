import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const safeErrorSetter = 'setError(String(redactToolEventValue((err as Error).message)));';

test('Eval Fleet IPC exception messages are redacted before entering the error banner', () => {
  const source = read('../apps/desktop/src/renderer/components/EvalFleetDashboardView.tsx');
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal(source.split(safeErrorSetter).length - 1, 2);
  assert.ok(!source.includes('setError((err as Error).message)'));
});

test('Memory V10 IPC exception messages are redacted before entering the error banner', () => {
  const source = read('../apps/desktop/src/renderer/components/MemoryV10View.tsx');
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal(source.split(safeErrorSetter).length - 1, 5);
  assert.ok(!source.includes('setError((err as Error).message)'));
});
