import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetV26MemoryPanel.tsx', import.meta.url),
  'utf8',
);

test('Fleet v26 orphan and tree disclosures expose stable, persistent controlled regions', () => {
  assert.ok(source.includes("import { useId, useMemo, useState } from 'react'"));
  assert.ok(source.includes('const disclosureBaseId = useId();'));

  for (const [name, state, region] of [
    ['orphans', 'showOrphans', 'orphansRegionId'],
    ['tree', 'showTree', 'treeRegionId'],
  ]) {
    assert.ok(source.includes('aria-expanded={' + state + '}'), name + ' button must expose expanded state');
    assert.ok(source.includes('aria-controls={' + region + '}'), name + ' button must reference its region');
    assert.ok(source.includes('id={' + region + '}'), name + ' region must expose its ID');
    assert.ok(source.includes('hidden={!' + state + '}'), name + ' region must be hidden while collapsed');
    assert.ok(
      source.includes("style={{ display: " + state + " ? 'block' : 'none' }}"),
      name + ' region must leave layout while collapsed',
    );
  }

  assert.doesNotMatch(source, /\{showOrphans \? \(/);
  assert.doesNotMatch(source, /\{showTree \? \(/);
});

test('Fleet v26 disclosure changes preserve existing content, toggles, filters and empty states', () => {
  for (const snippet of [
    'onClick={() => setShowOrphans((v) => !v)}',
    'onClick={() => setShowTree((v) => !v)}',
    '{o.name}',
    "t('fleet.v26.memoryNoEvidence')",
    'visible.map((row) => (',
    'row.depth * 18',
    'fleet.v26.admission.',
    "t('fleet.v26.memoryEmpty')",
    "t('fleet.v26.showDetails')",
    "t('fleet.v26.hideDetails')",
    "t('fleet.v26.showTree')",
    "t('fleet.v26.hideTree')",
  ]) {
    assert.ok(source.includes(snippet), 'existing behavior/content missing: ' + snippet);
  }
});
