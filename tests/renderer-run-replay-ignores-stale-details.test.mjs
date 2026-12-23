import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/RunReplayView.tsx', import.meta.url),
  'utf8',
);

test('run list and selected-run IPC work is discarded after unmount', () => {
  assert.ok(source.includes('useLayoutEffect(() => () => {'));
  assert.match(source, /loadGenRef\.current\s*\+=\s*1;[\s\S]*runsLoadGenRef\.current\s*\+=\s*1;/);
  assert.match(source, /const gen = \+\+runsLoadGenRef\.current;/);
  assert.match(source, /if \(gen !== runsLoadGenRef\.current\) return;/);
  assert.match(source, /if \(gen === runsLoadGenRef\.current\) setRunsLoading\(false\);/);
});

test('verify and replay IPC results only update the currently selected generation', () => {
  const start = source.indexOf('  const loadRunDetails = useCallback(');
  const end = source.indexOf('  // Invalidate page, verification and replay reads', start);
  assert.ok(start >= 0 && end > start);
  const helper = source.slice(start, end);
  assert.equal((helper.match(/if \(gen !== loadGenRef\.current\) return;/g) ?? []).length, 2);
  assert.match(helper, /if \(v !== null\) setVerification\(v\);/);
  assert.match(helper, /if \(r !== null\) setReplay\(r\);/);
});

test('selected run and event-filter changes invalidate old detail requests before passive effects', () => {
  assert.match(
    source,
    /useLayoutEffect\(\(\) => \(\) => \{\s*loadGenRef\.current \+= 1;\s*\}, \[selectedRunId, loadPage, loadRunDetails\]\)/,
  );
  assert.match(
    source,
    /useLayoutEffect\(\(\) => \(\) => \{\s*runsLoadGenRef\.current \+= 1;\s*\}, \[selectedRunId, t\]\)/,
  );
});

test('refresh reloads the selected run detail panels with one fresh generation', () => {
  const start = source.indexOf('  const refreshAll = useCallback(');
  const end = source.indexOf('  const doPauseResume = useCallback(', start);
  assert.ok(start >= 0 && end > start);
  const refresh = source.slice(start, end);
  assert.match(refresh, /loadGenRef\.current\s*\+=\s*1;\s*const gen = loadGenRef\.current;/);
  assert.match(refresh, /loadRunDetails\(selectedRunId, gen\);/);
});

test('all five Run Replay error paths use display-only credential redaction', () => {
  const expression = "setError(String(redactRunReplayValue(e instanceof Error ? e.message : t('runlog.loadError'))));";
  assert.equal(source.split(expression).length - 1, 5);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
});
