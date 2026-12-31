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

test('Fleet v19 dead-letter disclosure preserves default-open and lazy content behavior', () => {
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
  assert.ok(source.includes('{showDead ? ('));
  assert.ok(source.includes(') : null}'));
});
