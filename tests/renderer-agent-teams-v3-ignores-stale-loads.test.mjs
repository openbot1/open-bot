import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentTeamsV3View.tsx', import.meta.url),
  'utf8',
);

test('Agent Teams v3 ignores stale dashboard successes', () => {
  assert.match(source, /const requestGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+requestGeneration\.current/);
  assert.match(
    source,
    /const list = await callOpenBot<TeamV3Dashboard\[]>\([\s\S]*?\);\s*if \(requestId !== requestGeneration\.current\) return;\s*const next = list \?\? \[\];\s*setDashboards\(next\)/,
  );
});

test('Agent Teams v3 ignores stale errors and stale loading completion', () => {
  assert.match(
    source,
    /catch \{\s*if \(requestId !== requestGeneration\.current\) return;\s*setError\(t\('teamsV3\.loadError'\)\);\s*\}/,
  );
  assert.match(
    source,
    /finally \{\s*if \(requestId === requestGeneration\.current\) setLoading\(false\);\s*\}/,
  );
});

test('Agent Teams v3 preserves a valid current selection and avoids selection-driven refetches', () => {
  assert.match(source, /setSelectedId\(\(currentId\) => \{/);
  assert.match(source, /\}, \[t\]\);/);
  assert.doesNotMatch(source, /\}, \[selectedId, t\]\);/);
});

test('Agent Teams v3 invalidates outstanding dashboard reads on unmount', () => {
  assert.match(
    source,
    /return \(\) => \{\s*requestGeneration\.current \+= 1;\s*\};\s*\}, \[load\]\);/,
  );
});
