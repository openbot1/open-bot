import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/DoctorTeamPanel.tsx', import.meta.url),
  'utf8',
);

test('DoctorTeam engine redetect and bot-save share one synchronous action lock', () => {
  assert.match(source, /const engineActionInFlight = useRef\(false\)/);
  assert.match(source, /const engineActionGeneration = useRef\(0\)/);
  assert.match(source, /const beginEngineAction = \(label: string\): number \| null =>/);
  assert.match(source, /if \(!mountedRef\.current \|\| engineActionInFlight\.current\) return null;/);
  for (const name of ['redetect','saveEngine']) {
    const start = source.indexOf(`const ${name} = async`);
    const next = source.indexOf('\n  const ', start + 10);
    const handler = source.slice(start, next < 0 ? source.length : next);
    assert.match(handler, /beginEngineAction\(/);
    assert.match(handler, /finishEngineAction\(requestId\)/);
  }
});

test('DoctorTeam engine action results and errors are mount/action-generation guarded', () => {
  assert.match(source, /const isCurrentEngineAction = \(requestId: number\): boolean =>/);
  assert.match(source, /if \(isCurrentEngineAction\(requestId\)\) setEngineError/);
  assert.match(source, /engineActionGeneration\.current \+= 1;\s*engineActionInFlight\.current = false;/);
});

test('engine controls both respect the shared busy state', () => {
  assert.match(source, /disabled=\{!engineChanged \|\| engineActionBusy !== null \|\| savingEngine\}/);
  assert.match(source, /disabled=\{engineActionBusy !== null \|\| redetecting\}/);
});

test('engine save persists the exact bot captured at start and scopes panel feedback to its selection', () => {
  assert.match(source, /const botToSave = activeBot/);
  assert.match(source, /onBotUpdated\(saved\)/);
  assert.match(source, /if \(activeBotIdRef\.current === botToSave\.id\)/);
});
