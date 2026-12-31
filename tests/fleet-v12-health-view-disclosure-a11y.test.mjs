import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetV12HealthView.tsx', import.meta.url),
  'utf8',
);

test('Fleet v12 Pins and Rollouts disclosures expose accessible controlled regions', () => {
  assert.ok(source.includes("import { useId, useMemo, useState } from 'react'"));
  assert.ok(source.includes('const disclosureBaseId = useId();'));
  for (const id of ['pinsRegionId', 'rolloutsRegionId']) {
    assert.ok(source.includes('aria-controls={' + id + '}'));
    assert.ok(source.includes('id={' + id + '}'));
  }
  assert.ok(source.includes('aria-expanded={showPins}'));
  assert.ok(source.includes('aria-expanded={showRollouts}'));
  assert.ok(source.includes('<div id={pinsRegionId} hidden={!showPins}'));
  assert.ok(source.includes('<div id={rolloutsRegionId} hidden={!showRollouts}'));
  assert.ok(source.includes("style={{ display: showPins ? 'block' : 'none' }}"));
  assert.ok(source.includes("style={{ display: showRollouts ? 'block' : 'none' }}"));
});

test('Fleet v12 Pins and Rollouts details remain mounted and preserve their data output', () => {
  for (const snippet of [
    'const [showPins, setShowPins] = useState(true);',
    'const [showRollouts, setShowRollouts] = useState(true);',
    'onClick={() => setShowPins((v) => !v)}',
    'onClick={() => setShowRollouts((v) => !v)}',
    'dashboard.pins.length === 0',
    "t('fleetV12.pinsEmpty')",
    'dashboard.pins.map((p) => (',
    "t('fleetV12.pinNode')",
    'p.verifiedSha256',
    'p.driftReason',
    'dashboard.rollouts.length === 0',
    "t('fleetV12.rolloutEmpty')",
    'dashboard.rollouts.map((r) => (',
    'stageLabel(r.stage)',
    'r.activePercentage',
    'Math.round(r.fraction * 100)',
  ]) {
    assert.ok(source.includes(snippet), 'existing Fleet v12 behavior missing: ' + snippet);
  }
  assert.ok(!source.includes('{showPins && ('));
  assert.ok(!source.includes('{showRollouts && ('));
});
