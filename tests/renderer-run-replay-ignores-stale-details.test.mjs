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

test('run replay verification results are scoped to the selected-run generation', () => {
  const start = source.indexOf('// Load events + verify + replay when the run or filter changes.');
  const end = source.indexOf('  const selectedRun =', start);
  assert.ok(start >= 0 && end > start, 'selected-run load effect remains identifiable');
  const effect = source.slice(start, end);
  assert.match(effect, /loadGenRef\.current\s*\+=\s*1;\s*const gen = loadGenRef\.current;/);

  const verifyStart = effect.indexOf("callOpenBot<RunLogVerificationView | null>('runlog:verify'");
  const replayStart = effect.indexOf("callOpenBot<RunReplayStateView | null>('runlog:replay'");
  assert.ok(verifyStart >= 0 && replayStart > verifyStart, 'both asynchronous detail requests remain present');
  const verify = effect.slice(verifyStart, replayStart);
  const replay = effect.slice(replayStart);
  assert.match(verify, /if \(gen !== loadGenRef\.current\) return;/);
  assert.match(verify, /if \(v !== null\) setVerification\(v\);/);
  assert.match(replay, /if \(gen !== loadGenRef\.current\) return;/);
  assert.match(replay, /if \(r !== null\) setReplay\(r\);/);
});
