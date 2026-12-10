import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VoiceV24ToolTimersPanel.tsx', import.meta.url),
  'utf8',
);

test('Voice V24 alerts disclosure controls a labelled region', () => {
  assert.match(source, /id="voice-v24-timer-alerts-toggle"/);
  assert.match(source, /aria-expanded={showAlerts}/);
  assert.match(source, /aria-controls="voice-v24-timer-alerts-panel"/);
  assert.match(source, /id="voice-v24-timer-alerts-panel"/);
  assert.match(source, /role="region"/);
  assert.match(source, /aria-labelledby="voice-v24-timer-alerts-toggle"/);
  assert.match(source, /hidden={!showAlerts}/);
});

test('Voice V24 alerts list and empty state retain existing conditions', () => {
  assert.match(source, /showAlerts && (s*panel.alerts.length === 0/);
  assert.match(source, /voice.v24.panel.noAlerts/);
  assert.match(source, /panel.alerts.map((alert) =>/);
  assert.match(source, /alertKindLabel(alert.kind, t)/);
});
