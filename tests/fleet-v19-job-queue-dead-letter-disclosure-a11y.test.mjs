import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetV19JobQueuePanel.tsx', import.meta.url),
  'utf8',
);

test('Fleet v19 dead-letter disclosure exposes its controlled region to assistive technology', () => {
  assert.ok(source.includes("import { useId, useState } from 'react'"));
  assert.ok(source.includes('const deadDetailsId = useId();'));
  assert.ok(source.includes('aria-expanded={showDead}'));
  assert.ok(source.includes('aria-controls={deadDetailsId}'));
  assert.ok(source.includes('<div id={deadDetailsId} hidden={!showDead}'));
  assert.ok(source.includes("style={{ display: showDead ? 'block' : 'none' }}"));
  assert.ok(source.includes('onClick={() => setShowDead((v) => !v)}'));
});

test('Fleet v19 dead-letter disclosure preserves default-open and mounted content behavior', () => {
  for (const snippet of [
    'const [showDead, setShowDead] = useState(true);',
    'view.deadJobs.length === 0',
    "t('fleetV19.noDeadJobs')",
    'view.deadJobs.map((j) => (',
    'redactFleetPersistedDiagnostic(j.lastError)',
    'props.onRequeueDeadJob?.(j.jobId)',
    "t('fleetV19.requeue')",
  ]) {
    assert.ok(source.includes(snippet), 'existing dead-letter behavior missing: ' + snippet);
  }
  assert.ok(!source.includes('{showDead ? ('));
  const regionStart = source.indexOf('<div id={deadDetailsId} hidden={!showDead}');
  const regionEnd = source.indexOf('</div>', regionStart);
  assert.ok(regionStart >= 0, 'controlled Dead Letter region missing');
  assert.ok(regionEnd > regionStart, 'controlled Dead Letter region must stay mounted');
  const region = source.slice(regionStart, regionEnd);
  assert.ok(region.includes('view.deadJobs.length === 0'));
  assert.ok(region.includes('view.deadJobs.map((j) => ('));
  assert.ok(region.includes('redactFleetPersistedDiagnostic(j.lastError)'));
  assert.ok(region.includes('props.onRequeueDeadJob?.(j.jobId)'));
});
