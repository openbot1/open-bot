import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/SkillsView.tsx', import.meta.url),
  'utf8',
);

test('SkillsView serializes toggles per skill and disables that skill checkbox while pending', () => {
  assert.match(source, /const toggleInFlight = useRef\(new Set<string>\(\)\)/);
  assert.match(source, /toggleInFlight\.current\.has\(name\)/);
  assert.match(source, /toggleInFlight\.current\.add\(name\)/);
  assert.match(source, /toggleInFlight\.current\.delete\(name\)/);
  assert.match(source, /disabled=\{Boolean\(toggleBusy\[s\.name\]\)\}/);
});

test('SkillsView toggle completions do not update state after unmount', () => {
  assert.match(source, /await window\.openBot\.toggleSkill\(name, enabled\);\s*if \(!mountedRef\.current\) return;/);
  assert.match(source, /catch \(e\) \{\s*if \(!mountedRef\.current\) return;\s*setError/);
  assert.match(source, /if \(mountedRef\.current\) \{\s*setToggleBusy/);
});

test('SkillsView install completion is generation- and mount-guarded', () => {
  assert.match(source, /const installGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+installGeneration\.current/);
  assert.match(source, /requestId !== installGeneration\.current/);
  assert.match(source, /if \(mountedRef\.current && requestId === installGeneration\.current\) setInstalling\(false\)/);
});

test('SkillsView cleanup invalidates pending install as well as existing readers', () => {
  assert.match(source, /viewLoadGeneration\.current \+= 1;\s*installGeneration\.current \+= 1;/);
});
