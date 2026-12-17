import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/EventLogViewer.tsx'),
  'utf8',
);

test('EventLog replay numeric step input has the localized step accessible name', () => {
  const marker = 'data-testid="eventlog-travel-step-input"';
  const markerIndex = SOURCE.indexOf(marker);
  assert.notEqual(markerIndex, -1, 'numeric step input remains present');
  const inputStart = SOURCE.lastIndexOf('<input', markerIndex);
  const inputEnd = SOURCE.indexOf('/>', markerIndex);
  assert.ok(inputStart >= 0 && inputEnd > markerIndex, 'numeric step input remains a self-closing input');
  const input = SOURCE.slice(inputStart, inputEnd);
  assert.match(input, /type="number"/);
  assert.match(input, /aria-label=\{t\('eventLogTravel\.step'\)\}/);
  assert.match(input, /min=\{0\}/);
  assert.match(input, /max=\{entries\.length\}/);
});
