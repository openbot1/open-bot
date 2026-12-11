import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/SkillsView.tsx'),
  'utf8',
);

test('SkillsView ignores late detail responses after another skill is selected', () => {
  assert.match(VIEW, /const viewLoadGeneration = useRef\(0\);/);
  assert.match(VIEW, /const requestId = \+\+viewLoadGeneration\.current;/);
  assert.match(
    VIEW,
    /const res = await window\.openBot\.readSkill\(name\);\s*if \(viewLoadGeneration\.current !== requestId\) return;\s*setViewContent\(res\.content\);/,
    'a late skill detail success cannot replace the currently selected skill content',
  );
  assert.match(
    VIEW,
    /if \(viewLoadGeneration\.current === requestId\) \{\s*setError\(e instanceof Error \? e\.message : t\('skills\.readError'\)\);\s*setViewing\(''\);\s*\}/,
    'a stale detail error cannot close or replace the current detail panel',
  );
  assert.match(
    VIEW,
    /if \(viewLoadGeneration\.current === requestId\) \{\s*setViewLoading\(false\);\s*\}/,
    'a stale detail completion cannot clear the current loading indicator',
  );
});

test('SkillsView invalidates pending detail work on close, install completion and unmount', () => {
  assert.match(
    VIEW,
    /if \(viewing === name\) \{\s*viewLoadGeneration\.current \+= 1;\s*setViewing\(''\);/,
    'closing the selected skill invalidates its pending read',
  );
  assert.ok(
    /useEffect\(\(\) => \(\) => \{\s*viewLoadGeneration\.current \+= 1;/.test(VIEW)
      || /useEffect\(\(\) => \{[\s\S]*?return \(\) => \{[\s\S]*?viewLoadGeneration\.current \+= 1;/.test(VIEW),
    'unmount invalidates pending detail work in either the concise or combined effect cleanup',
  );
  assert.match(
    VIEW,
    /viewLoadGeneration\.current \+= 1;\s*setViewing\(''\);\s*setViewContent\(''\);\s*setViewLoading\(false\);\s*await load\(\);/,
    'successful installation closes and invalidates a pending detail read',
  );
});
