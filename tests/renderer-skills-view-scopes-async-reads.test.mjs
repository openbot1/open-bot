import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/SkillsView.tsx', import.meta.url),
  'utf8',
);

test('Skills list/reload reads publish only from the latest mounted request', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(source, /const listGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+listGeneration\.current/);
  assert.match(source, /requestId === listGeneration\.current/);
  assert.match(source, /if \(isCurrent\(\)\) setLoading\(false\)/);
});

test('Skills SKILL.md reads are latest-wins when changing or closing a viewed skill', () => {
  assert.match(source, /const viewGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+viewGeneration\.current/);
  assert.match(source, /if \(isCurrent\(\)\) setViewLoading\(false\)/);
  assert.match(source, /if \(viewing === name\) \{\s*viewGeneration\.current \+= 1;/);
});

test('Skills list and detail requests are invalidated on unmount', () => {
  assert.match(source, /mountedRef\.current = false;\s*listGeneration\.current \+= 1;\s*viewGeneration\.current \+= 1;/);
});

test('stale Skills list/detail errors cannot overwrite current state', () => {
  assert.match(source, /catch \(e\) \{\s*if \(isCurrent\(\)\) setError/);
  assert.match(source, /catch \(e\) \{\s*if \(!isCurrent\(\)\) return;/);
});
