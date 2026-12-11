import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/DoctorTeamPanel.tsx', import.meta.url),
  'utf8',
);

test('DoctorTeam read paths have independent mounted request generations', () => {
  assert.match(source, /const doctorGeneration = useRef\(0\)/);
  assert.match(source, /const teamLoadGeneration = useRef\(0\)/);
  assert.match(source, /const railGeneration = useRef\(0\)/);
  assert.match(source, /requestId === doctorGeneration\.current/);
  assert.match(source, /requestId === teamLoadGeneration\.current/);
  assert.match(source, /requestId === railGeneration\.current/);
});

test('Doctor checks are bound to the selected bot captured at request start', () => {
  assert.match(source, /const activeBotIdRef = useRef\(activeBot\?\.id \?\? null\)/);
  assert.match(source, /const targetBotId = activeBotIdRef\.current/);
  assert.match(source, /activeBotIdRef\.current === targetBotId/);
  assert.match(source, /doctorGeneration\.current \+= 1;\s*setChecks\(null\)/);
});

test('team/shared-bot and model-rail results/errors/loading are mounted/request scoped', () => {
  assert.match(source, /if \(isCurrent\(\)\) setTeamError/);
  assert.match(source, /if \(isCurrent\(\)\) setTeamLoading\(false\)/);
  assert.match(source, /if \(isCurrent\(\)\) setRailError/);
  assert.match(source, /if \(isCurrent\(\)\) setRail\(nextRail\)/);
});

test('DoctorTeam read generations are invalidated on unmount', () => {
  assert.match(source, /mountedRef\.current = false;\s*doctorGeneration\.current \+= 1;\s*teamLoadGeneration\.current \+= 1;\s*railGeneration\.current \+= 1;/);
});

test('engine redetect does not publish late errors or loading state after unmount', () => {
  assert.match(source, /await window\.openBot\.redetectEngines\(\);\s*if \(!mountedRef\.current\) return;/);
  assert.match(source, /if \(mountedRef\.current\) setRedetecting\(false\)/);
});
