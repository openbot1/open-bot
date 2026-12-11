import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(
  path.join(root, 'apps', 'desktop', 'src', 'renderer', 'components', 'RunReplayView.tsx'),
  'utf8',
);

test('run replay verification and replay responses are scoped to the selected-run generation', () => {
  const helperStart = source.indexOf('  const loadRunDetails = useCallback(');
  const effectStart = source.indexOf('// Load events + verify + replay when the run or filter changes.');
  assert.ok(helperStart >= 0 && effectStart > helperStart, 'shared detail loader precedes selected-run effect');
  const helper = source.slice(helperStart, effectStart);

  const verifyStart = helper.indexOf("callOpenBot<RunLogVerificationView | null>('runlog:verify'");
  const replayStart = helper.indexOf("callOpenBot<RunReplayStateView | null>('runlog:replay'");
  assert.ok(verifyStart >= 0 && replayStart > verifyStart, 'both asynchronous detail requests remain present');
  const verify = helper.slice(verifyStart, replayStart);
  const replay = helper.slice(replayStart);
  assert.match(verify, /if \(gen !== loadGenRef\.current\) return;/);
  assert.match(verify, /if \(v !== null\) setVerification\(v\);/);
  assert.match(replay, /if \(gen !== loadGenRef\.current\) return;/);
  assert.match(replay, /if \(r !== null\) setReplay\(r\);/);
});

test('run changes and explicit refresh both reload detail data under a fresh generation', () => {
  const effectStart = source.indexOf('// Load events + verify + replay when the run or filter changes.');
  const refreshStart = source.indexOf('  const refreshAll = useCallback(', effectStart);
  const actionsEnd = source.indexOf('  const doPauseResume = useCallback(', refreshStart);
  assert.ok(effectStart >= 0 && refreshStart > effectStart && actionsEnd > refreshStart);
  const effect = source.slice(effectStart, refreshStart);
  const refresh = source.slice(refreshStart, actionsEnd);
  assert.match(effect, /loadGenRef\.current\s*\+=\s*1;\s*const gen = loadGenRef\.current;/);
  assert.match(effect, /loadRunDetails\(selectedRunId, gen\);/);
  assert.match(effect, /\[selectedRunId, loadPage, loadRunDetails\]/);
  assert.match(refresh, /loadGenRef\.current\s*\+=\s*1;\s*const gen = loadGenRef\.current;/);
  assert.match(refresh, /loadRunDetails\(selectedRunId, gen\);/);
  assert.match(refresh, /\[loadRuns, loadPage, loadRunDetails, selectedRunId\]/);
});
