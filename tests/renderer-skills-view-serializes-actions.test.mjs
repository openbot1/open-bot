import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/SkillsView.tsx', import.meta.url),
  'utf8',
);

test('Skills toggles, reload and install share a synchronous action lock', () => {
  assert.match(source, /const actionInFlight = useRef\(false\)/);
  assert.match(source, /const actionGeneration = useRef\(0\)/);
  assert.match(source, /const beginAction = \(label: string\): number \| null =>/);
  assert.match(source, /if \(!mountedRef\.current \|\| loading \|\| actionInFlight\.current\) return null;/);
  for (const name of ['toggle','reload','install']) {
    const start = source.indexOf(`const ${name} = async`);
    const next = source.indexOf('\n  const ', start + 10);
    const handler = source.slice(start, next < 0 ? source.length : next);
    assert.match(handler, /beginAction\(/);
    assert.match(handler, /finishAction\(requestId\)/);
  }
});

test('late Skills action success/errors are ignored after unmount or a newer action', () => {
  assert.match(source, /const isCurrentAction = \(requestId: number\): boolean =>/);
  assert.match(source, /if \(isCurrentAction\(requestId\)\) setError/);
  assert.match(source, /if \(isCurrentAction\(requestId\)\) setInstallError/);
  assert.match(source, /if \(isCurrentAction\(requestId\)\) \{\s*setSkills/);
  assert.match(source, /actionGeneration\.current \+= 1;\s*actionInFlight\.current = false;/);
});

test('Skills mutation controls respect the shared action busy state', () => {
  assert.match(source, /disabled=\{actionBusy !== null\}/);
  assert.match(source, /disabled=\{actionBusy !== null \|\| installing/);
});
