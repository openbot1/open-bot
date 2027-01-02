import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentTeamsV2View.tsx', import.meta.url),
  'utf8',
);

test('Agent Teams v2 refreshes are last-request-wins and cannot update after unmount', () => {
  assert.ok(source.includes('const listRequestIdRef = useRef(0);'));
  assert.ok(source.includes('const mountedRef = useRef(false);'));
  assert.match(source, /const requestId = \+\+listRequestIdRef\.current;/);
  assert.match(source, /const isCurrent = \(\) => mountedRef\.current && listRequestIdRef\.current === requestId;/);
  assert.match(source, /if \(!isCurrent\(\)\) return;/);
  assert.match(source, /if \(isCurrent\(\)\) setLoading\(false\);/);
  assert.match(source, /mountedRef\.current = false;\s*listRequestIdRef\.current \+= 1;/);
});

test('changing the selected team does not trigger another dashboard IPC read', () => {
  assert.ok(source.includes('const selectedIdRef = useRef<string | null>(null);'));
  assert.ok(source.includes('selectedIdRef.current = d.teamId; setSelectedId(d.teamId);'));
  assert.ok(source.includes('const currentId = selectedIdRef.current;'));
  assert.ok(source.includes('}, [t]);'), 'load callback only changes when translated copy changes');
  assert.ok(!source.includes('}, [selectedId, t]);'));
});

test('Agent Teams v2 exposes persistent loading and assertive error announcements', () => {
  assert.match(source, /<p role="status" aria-live="polite" aria-atomic="true" data-testid="agent-teams-v2-loading">/);
  assert.match(source, /<p role="alert" aria-live="assertive" data-testid="agent-teams-v2-error">\{error\}<\/p>/);
  assert.ok(source.includes("if (list === null)"));
  assert.ok(source.includes("setError(t('teamsV2.loadError'))"));
});
