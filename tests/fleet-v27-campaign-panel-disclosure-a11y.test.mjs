import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetV27CampaignPanel.tsx', import.meta.url),
  'utf8',
);

test('Fleet v27 campaign details expose a unique, persistent disclosure region', () => {
  assert.ok(source.includes("import { useId, useMemo, useState } from 'react'"));
  assert.ok(source.includes('const disclosureBaseId = useId();'));
  assert.ok(source.includes('const isExpandable = row.latestAggregate !== null;'));
  assert.ok(source.includes('const isOpen = isExpandable && expandedId === row.id;'));
  assert.ok(source.includes('encodeURIComponent(row.id)'));
  assert.ok(source.includes('disabled={!isExpandable}'));
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes('aria-controls={detailsId}'));
  assert.ok(source.includes('<div id={detailsId} hidden={!isOpen}'));
  assert.ok(source.includes("style={{ display: isOpen ? 'block' : 'none' }}"));
  assert.ok(!source.includes('{expandedId === row.id && row.latestAggregate ? ('));
});

test('Fleet v27 campaign disclosure preserves latest-run metrics and non-campaign sections', () => {
  for (const snippet of [
    'onClick={() => setExpandedId(isOpen ? null : row.id)}',
    't(\'fleet.v27.latestRun\')',
    't(\'fleet.v27.progress\')',
    'row.latestAggregate.succeeded',
    'row.latestAggregate.failed',
    'row.latestAggregate.timedOut',
    'row.latestAggregate.skipped',
    'row.latestAggregate.cancelled',
    'row.latestAggregate.running',
    'row.latestAggregate.queued',
    'view.activeRuns.length',
    'view.finishedRuns.length',
    'view.finishedRuns.map((run) => (',
  ]) {
    assert.ok(source.includes(snippet), 'existing campaign detail content missing: ' + snippet);
  }
});
