import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryV27Panel.tsx', import.meta.url),
  'utf8',
);

test('Memory v27 disclosure buttons control stable, persistently mounted regions', () => {
  assert.ok(source.includes("import { useId, useMemo, useState } from 'react'"));
  assert.ok(source.includes('const disclosureBaseId = useId();'));

  for (const [name, state, region] of [
    ['facts', 'showFacts', 'factsRegionId'],
    ['entities', 'showEntities', 'entitiesRegionId'],
    ['episodes', 'showEpisodes', 'episodesRegionId'],
    ['blocks', 'showBlocks', 'blocksRegionId'],
    ['history', 'showHistory', 'historyRegionId'],
  ]) {
    assert.ok(source.includes('aria-expanded={' + state + '}'), name + ' button must expose expanded state');
    assert.ok(source.includes('aria-controls={' + region + '}'), name + ' button must reference its region');
    assert.ok(source.includes('id={' + region + '}'), name + ' region must expose its ID');
    assert.ok(source.includes('hidden={!'+ state + '}'), name + ' region must be hidden while collapsed');
    assert.ok(
      source.includes("style={{ display: " + state + " ? 'block' : 'none' }}"),
      name + ' region must leave layout while collapsed',
    );
  }

  for (const state of ['showFacts', 'showEntities', 'showEpisodes', 'showBlocks', 'showHistory']) {
    assert.ok(!source.includes('{' + state + ' ? ('), state + ' content must remain mounted');
  }
});

test('Memory v27 disclosure changes preserve existing toggles, filters, rows and empty states', () => {
  for (const snippet of [
    'onClick={() => setShowFacts((v) => !v)}',
    'onClick={() => setShowEntities((v) => !v)}',
    'onClick={() => setShowEpisodes((v) => !v)}',
    'onClick={() => setShowBlocks((v) => !v)}',
    'onClick={() => setShowHistory((v) => !v)}',
    'const visibleFacts = view.topFacts.filter(',
    "t('memoryV27.topFacts')",
    "t('memoryV27.topEntities')",
    "t('memoryV27.recentEpisodes')",
    "t('memoryV27.blocks')",
    "t('memoryV27.history')",
    "t('memoryV27.noResults')",
    'visibleFacts.map((f) => (',
    'view.topEntities.map((e) => (',
    'view.recentEpisodes.map((e) => (',
    'view.blocks.map((b) => (',
    'view.history.map((h) => (',
  ]) {
    assert.ok(source.includes(snippet), 'existing behavior/content missing: ' + snippet);
  }
});
