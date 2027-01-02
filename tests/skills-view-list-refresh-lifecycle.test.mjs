import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../apps/desktop/src/renderer/components/SkillsView.tsx', import.meta.url), 'utf8');

test('Skills list loads are last-request-wins across initial load and reload actions', () => {
  assert.ok(source.includes('const listLoadRequestRef = useRef(0);'));
  assert.match(source, /const requestId = \\+\\+listLoadRequestRef\\.current;/);
  assert.match(source, /const isCurrent = \\(\\) => mountedRef\\.current && listLoadRequestRef\\.current === requestId;/);
  assert.match(source, /const nextSkills = await window\\.openBot\\.listSkills\\(\\);\\s*if \\(!isCurrent\\(\\)\\) return;\\s*setSkills\\(nextSkills\\);/);
});

test('Skills list loads cannot update state after the view unmounts', () => {
  assert.match(source, /mountedRef\\.current = true;\\s*void load\\(\\);\\s*return \\(\\) => \\{\\s*mountedRef\\.current = false;\\s*listLoadRequestRef\\.current \\+= 1;\\s*skillReadSequenceRef\\.current \\+= 1;/);
  assert.ok(source.includes('if (!mountedRef.current) return;'));
});

test('stale skill-list requests cannot clear the current request loading state', () => {
  assert.match(source, /if \\(isCurrent\\(\\)\\) setLoading\\(false\\);/);
});
