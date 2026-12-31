import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetView.tsx', import.meta.url),
  'utf8',
);

test('Fleet root dashboard toggles expose their three controlled disclosure regions', () => {
  assert.ok(source.includes("import { useCallback, useEffect, useId, useState } from 'react'"));
  assert.ok(source.includes('const disclosureBaseId = useId();'));
  for (const id of ['v8RegionId', 'v11HealthRegionId', 'v11RolloutRegionId']) {
    assert.ok(source.includes('aria-controls={' + id + '}'));
    assert.ok(source.includes('id={' + id + '}'));
  }
  assert.ok(source.includes('aria-expanded={showV8}'));
  assert.ok(source.includes('aria-expanded={showV11Health}'));
  assert.ok(source.includes('aria-expanded={showV11Rollout}'));
  assert.ok(source.includes('hidden={!showV8}'));
  assert.ok(source.includes('hidden={!showV11Health}'));
  assert.ok(source.includes('hidden={!showV11Rollout}'));
});

test('Fleet root disclosure preserves toggle behavior and lazy child mounting', () => {
  for (const snippet of [
    'onClick={() => setShowV8((v) => !v)}',
    'onClick={() => setShowV11Health((v) => !v)}',
    'onClick={() => setShowV11Rollout((v) => !v)}',
    '{showV8 ? <FleetV8View /> : null}',
    '{showV11Health ? <FleetV11HealthView /> : null}',
    '{showV11Rollout ? <FleetV11RolloutView /> : null}',
  ]) {
    assert.ok(source.includes(snippet), 'existing Fleet root behavior missing: ' + snippet);
  }
  assert.ok(!source.includes('{showV8 && <FleetV8View />}'));
  assert.ok(!source.includes('{showV11Health && <FleetV11HealthView />}'));
  assert.ok(!source.includes('{showV11Rollout && <FleetV11RolloutView />}'));
});
