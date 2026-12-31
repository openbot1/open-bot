import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetV28RuntimePanel.tsx', import.meta.url),
  'utf8',
);

test('Fleet v28 runtime row disclosures expose state and keep unique details regions mounted', () => {
  assert.ok(source.includes("import { useId, useState } from 'react'"));
  assert.ok(source.includes('const disclosureBaseId = useId();'));
  assert.ok(source.includes('const detailsId = `${disclosureBaseId}-runtime-${encodeURIComponent(row.conversationId)}`;'));
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes('aria-controls={detailsId}'));
  assert.ok(source.includes('<div id={detailsId} hidden={!isOpen}'));
  assert.ok(source.includes("style={{ display: isOpen ? 'block' : 'none' }}"));
  assert.ok(source.includes('onClick={() => setExpanded(isOpen ? null : row.conversationId)}'));
  assert.ok(!source.includes('{isOpen && ('));
});

test('Fleet v28 runtime disclosure preserves resource, health, lifecycle and eviction details', () => {
  for (const snippet of [
    'view.running',
    'view.queued',
    'view.maxConcurrent',
    'view.totalCpuUsed',
    'view.totalRamUsedMB',
    'view.totalDiskUsedMB',
    'row.conversationId',
    'row.profileId',
    't(`fleet.v28.status.${row.state}`)',
    't(`fleet.v28.health.${row.health}`)',
    'row.cpuUsed} / {row.cpuLimit',
    'row.ramUsedMB} / {row.ramLimitMB',
    'row.diskUsedMB} / {row.diskLimitMB',
    'formatIdle(row.idleMs)',
    'row.restarts',
    'row.hasSavedState ?',
    'row.overLimit.length > 0',
    'view.recentEvictions.map((e) => (',
    'formatIdle(e.idleMs)',
    'e.stateSaved ?',
  ]) {
    assert.ok(source.includes(snippet), 'existing runtime behavior missing: ' + snippet);
  }
});
