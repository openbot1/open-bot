import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/CheckpointPanel.tsx'),
  'utf8',
);

test('checkpoint list results are owned by the current bot and latest request', () => {
  assert.match(VIEW, /const botIdRef = useRef\(botId\)/);
  assert.match(VIEW, /botIdRef\.current = botId/);
  assert.match(VIEW, /const visibleRuns = runsForBotId === botId \? runs : \[\]/);

  const start = VIEW.indexOf('  const load = useCallback');
  const end = VIEW.indexOf('\n  useEffect(() => {', start);
  const load = VIEW.slice(start, end);

  assert.match(load, /const requestedBotId = botId/);
  assert.match(load, /const requestId = \+\+loadRequestRef\.current/);
  assert.match(load, /window\.openBot\.listBotCheckpoints\(requestedBotId\)/);
  assert.match(load, /botIdRef\.current === requestedBotId/);
  assert.match(load, /loadRequestRef\.current === requestId/);
  assert.match(load, /if \(!isCurrent\(\)\) return;/);
  assert.match(load, /if \(isCurrent\(\)\) setLoading\(false\)/);
});

test('unmount invalidates pending checkpoint reads and replay operations', () => {
  assert.match(VIEW, /const mountedRef = useRef\(false\)/);
  assert.match(
    VIEW,
    /return \(\) => \{\s*mountedRef\.current = false;\s*loadRequestRef\.current \+= 1;\s*replayRequestRef\.current \+= 1;/,
  );
  assert.match(VIEW, /mountedRef\.current = true/);
});

test('late replay from a previous bot cannot append into the current chat', () => {
  const start = VIEW.indexOf('  const replay = async');
  const end = VIEW.indexOf('\n  return (', start);
  const replay = VIEW.slice(start, end);

  assert.match(replay, /const requestedBotId = botId/);
  assert.match(replay, /const requestId = \+\+replayRequestRef\.current/);
  assert.match(replay, /window\.openBot\.replayRun\(requestedBotId, runId, stepIndex\)/);
  assert.match(replay, /replayRequestRef\.current === requestId/);
  assert.match(replay, /if \(!isCurrent\(\)\) return;\s*onReplayedRef\.current\(res\.text\)/);
  assert.match(replay, /if \(isCurrent\(\)\) setReplaying\(''\)/);
});

test('changing the selected bot invalidates a pending replay and clears its busy state', () => {
  assert.match(
    VIEW,
    /useEffect\(\(\) => \{\s*replayRequestRef\.current \+= 1;\s*setReplaying\(''\);\s*setError\(''\);\s*void load\(\);\s*\}, \[load\]\)/,
  );
});
