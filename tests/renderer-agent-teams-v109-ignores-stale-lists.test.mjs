import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentTeamsView.tsx', import.meta.url),
  'utf8',
);

test('Agent Teams v1.09 ignores stale team-list successes', () => {
  assert.match(source, /const requestGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+requestGeneration\.current/);
  assert.match(
    source,
    /const list = await callOpenBot<TeamV109Summary\[]>\([\s\S]*?\);\s*if \(requestId !== requestGeneration\.current\) return;\s*const next = list \?\? \[\];\s*setTeams\(next\)/,
  );
});

test('Agent Teams v1.09 ignores stale list errors and loading completion', () => {
  assert.match(
    source,
    /catch \{\s*if \(requestId !== requestGeneration\.current\) return;\s*setError\(t\('teamsV109\.loadError'\)\);\s*\}/,
  );
  assert.match(
    source,
    /finally \{\s*if \(requestId === requestGeneration\.current\) setLoading\(false\);\s*\}/,
  );
});

test('Agent Teams v1.09 preserves valid selection without selection-triggered list refetches', () => {
  assert.match(source, /setSelectedId\(\(currentId\) => \{/);
  assert.match(source, /\}, \[t\]\);/);
  assert.doesNotMatch(source, /\}, \[selectedId, t\]\);/);
});

test('Agent Teams v1.09 cleanup invalidates list requests while detail requests retain their own cancellation', () => {
  assert.match(
    source,
    /return \(\) => \{\s*requestGeneration\.current \+= 1;\s*\};\s*\}, \[load\]\);/,
  );
  assert.match(source, /let cancelled = false;[\s\S]*?if \(!cancelled\) setDetail\(d\)/);
});
