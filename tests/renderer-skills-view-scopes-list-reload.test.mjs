import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/SkillsView.tsx', import.meta.url),
  'utf8',
);

test('SkillsView list loading publishes only the newest mounted skills snapshot', () => {
  assert.match(source, /const listLoadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+listLoadGeneration\.current/);
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== listLoadGeneration\.current\) return;/);
  assert.match(source, /if \(mountedRef\.current && requestId === listLoadGeneration\.current\) setLoading\(false\)/);
});

test('SkillsView reload actions cannot publish stale success/error after a newer reload or unmount', () => {
  assert.match(source, /const reloadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+reloadGeneration\.current/);
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== reloadGeneration\.current\) return;/);
});

test('SkillsView cleanup invalidates list, reload, and detail reads', () => {
  assert.match(
    source,
    /mountedRef\.current = false;\s*listLoadGeneration\.current \+= 1;\s*reloadGeneration\.current \+= 1;\s*viewLoadGeneration\.current \+= 1;/,
  );
  assert.match(source, /viewLoadGeneration\.current !== requestId/);
});
