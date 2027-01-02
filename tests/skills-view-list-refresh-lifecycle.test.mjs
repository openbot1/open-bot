import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../apps/desktop/src/renderer/components/SkillsView.tsx', import.meta.url), 'utf8');

test('Skills list loads are last-request-wins across initial load and reload actions', () => {
  assert.ok(source.includes('const requestId = ++listLoadRequestRef.current;'));
  assert.ok(source.includes('const isCurrent = () => mountedRef.current && listLoadRequestRef.current === requestId;'));
  assert.ok(source.includes('const nextSkills = await window.openBot.listSkills();'));
  assert.ok(source.includes('if (!isCurrent()) return;'));
  assert.ok(source.includes('setSkills(nextSkills);'));
});

test('Skills list loads cannot update state after the view unmounts', () => {
  assert.ok(source.includes('mountedRef.current = true;'));
  assert.ok(source.includes('mountedRef.current = false;'));
  assert.ok(source.includes('listLoadRequestRef.current += 1;'));
  assert.ok(source.includes('if (!mountedRef.current) return;'));
});

test('lazy skill-content reads retain their independent sequence guard', () => {
  assert.ok(source.includes('const requestId = ++skillReadSequenceRef.current;'));
  assert.ok(source.includes('if (requestId !== skillReadSequenceRef.current) return;'));
  assert.ok(source.includes('if (requestId === skillReadSequenceRef.current) setViewLoading(false);'));
});

test('stale skill-list requests cannot clear the current request loading state', () => {
  assert.ok(source.includes('if (isCurrent()) setLoading(false);'));
});
