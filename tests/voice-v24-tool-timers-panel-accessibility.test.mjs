import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VoiceV24ToolTimersPanel.tsx', import.meta.url),
  'utf8',
);

test('Voice v24 tool timer alerts disclosure controls a persistent region', () => {
  assert.ok(source.includes("import { useId, useState } from 'react'"));
  assert.ok(source.includes('aria-expanded={showAlerts}'));
  assert.ok(source.includes('aria-controls={alertsRegionId}'));
  assert.ok(source.includes('id={alertsRegionId}'));
  assert.ok(source.includes('hidden={!showAlerts}'));
  assert.ok(source.includes("style={{ display: showAlerts ? 'block' : 'none' }}"));
  assert.doesNotMatch(source, /\{showAlerts && \(/);
  assert.ok(source.includes('onClick={() => setShowAlerts((v) => !v)}'));
});

test('collapsing alerts preserves the empty state and alert contents unchanged', () => {
  assert.ok(source.includes("t('voice.v24.panel.noAlerts')"));
  assert.ok(source.includes('panel.alerts.map((alert) => ('));
  assert.ok(source.includes('<li key={alert.id}>'));
  assert.ok(source.includes('alertKindLabel(alert.kind, t)'));
  assert.ok(source.includes('{alert.message}'));
});
