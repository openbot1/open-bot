import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryV26Panel.tsx', import.meta.url),
  'utf8',
);

test('Memory v26 disclosure buttons control stable, persistently mounted regions', () => {
  assert.ok(source.includes("import { useId, useMemo, useState } from 'react'"));
  assert.ok(source.includes('const disclosureBaseId = useId();'));

  for (const [name, state, region] of [
    ['blocks', 'showBlocks', 'blocksRegionId'],
    ['conflicts', 'showConflicts', 'conflictsRegionId'],
    ['audit', 'showAudit', 'auditRegionId'],
    ['archive', 'showArchive', 'archiveRegionId'],
  ]) {
    assert.ok(source.includes(`aria-expanded={${state}}`), `${name} button must expose expanded state`);
    assert.ok(source.includes(`aria-controls={${region}}`), `${name} button must reference its region`);
    assert.ok(source.includes(`id={${region}}`), `${name} region must expose its stable ID`);
    assert.ok(source.includes(`hidden={!${state}}`), `${name} region must be hidden while collapsed`);
    assert.ok(
      source.includes(`style={{ display: ${state} ? 'block' : 'none' }}`),
      `${name} region must leave layout while collapsed`,
    );
  }

  assert.ok(source.includes('const detailsId = `${disclosureBaseId}-block-${encodeURIComponent(row.id)}`;'));
  assert.ok(source.includes('aria-expanded={expandedBlock === row.id}'));
  assert.ok(source.includes('aria-controls={detailsId}'));
  assert.ok(source.includes('id={detailsId}'));
  assert.ok(source.includes('hidden={expandedBlock !== row.id}'));
  assert.ok(source.includes("style={{ display: expandedBlock === row.id ? 'block' : 'none' }}"));

  assert.doesNotMatch(source, /\{showBlocks \? \(/);
  assert.doesNotMatch(source, /\{showConflicts \? \(/);
  assert.doesNotMatch(source, /\{showAudit \? \(/);
  assert.doesNotMatch(source, /\{showArchive \? \(/);
  assert.doesNotMatch(source, /\{expandedBlock === row\.id \? \(/);
});

test('Memory v26 disclosure semantics preserve all existing detail content and toggles', () => {
  for (const snippet of [
    'onClick={() => setShowBlocks((v) => !v)}',
    'onClick={() => setExpandedBlock((v) => (v === row.id ? null : row.id))}',
    'onClick={() => setShowConflicts((v) => !v)}',
    'onClick={() => setShowAudit((v) => !v)}',
    'onClick={() => setShowArchive((v) => !v)}',
    '{row.preview}',
    'view.openConflicts.map((c) => (',
    'view.recentAudit.map((e) => (',
    'view.recentArchive.map((e) => (',
    't(\'memoryV26.auditEmpty\')',
    't(\'memoryV26.archiveEmpty\')',
  ]) {
    assert.ok(source.includes(snippet), `existing behavior/content missing: ${snippet}`);
  }
});
