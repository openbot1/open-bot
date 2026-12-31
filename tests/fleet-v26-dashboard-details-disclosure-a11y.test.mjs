import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetV26Dashboard.tsx', import.meta.url),
  'utf8',
);

test('Fleet v26 dashboard detail disclosure exposes state and a persistent controlled region', () => {
  assert.ok(source.includes("import { useId, useMemo, useState } from 'react'"));
  assert.ok(source.includes('const detailsRegionId = useId();'));
  assert.ok(source.includes("const detailsAvailable = !['overview', 'resources', 'health'].includes(tab);"));
  assert.ok(source.includes('aria-expanded={expanded}'));
  assert.ok(source.includes('aria-label={`${expanded ? t(\'fleet.v26.hideDetails\') : t(\'fleet.v26.showDetails\')}: ${t(`fleet.v26.tab.${tab}`)}`}'));
  assert.ok(source.includes('{detailsAvailable ? ('));
  assert.ok(!source.includes('<button type="button" onClick={() => setExpanded((v) => !v)}'));
  assert.ok(source.includes('aria-controls={detailsRegionId}'));
  assert.ok(source.includes('id={detailsRegionId}'));
  assert.ok(source.includes('hidden={!expanded}'));
  assert.ok(source.includes("style={{ display: expanded ? 'block' : 'none' }}"));
  assert.ok(!source.includes('{expanded ? (\n            <dl'));
});

test('Fleet v26 disclosure preserves lazy tab detail data and existing navigation', () => {
  for (const snippet of [
    "onClick={() => { setTab(key); setExpanded(false); }}",
    "onClick={() => setTab(row.key)}",
    "setExpanded((v) => !v)",
    "t('fleet.v26.showDetails')",
    "t('fleet.v26.hideDetails')",
    "t('fleet.v26.botsTotal')",
    'view.bots.counts.total',
    "t('fleet.v26.blocksTotal')",
    'view.sharedBlocks.counts.blocks',
    "t('fleet.v26.skillsTotal')",
    'view.skills.counts.skills',
    "t('fleet.v26.hooksTotal')",
    'view.hooks.counts.hooks',
    "t('fleet.v26.pluginsTotal')",
    'view.plugins.counts.plugins',
    "t('fleet.v26.appsTotal')",
    'view.mcpApps.counts.resources',
    "t('fleet.v26.memoryNodes')",
    'view.memory.nodes',
    "t('fleet.v26.settingsHint')",
    'view.settings.summary',
  ]) {
    assert.ok(source.includes(snippet), 'existing Fleet v26 behavior/content missing: ' + snippet);
  }
});
