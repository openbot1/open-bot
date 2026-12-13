/**
 * P0-C Memory navigation regression contract.
 *
 * This first safe slice is test-only. It freezes the 14 existing destinations,
 * their intended P0-C grouping, stable button test IDs, current panel mapping,
 * and existing localized tab labels before any UI files are edited.
 *
 * The rendered grouped-navigation/filter assertions must be extended when the
 * UI implementation is added after the pending local-only P0-A file list has
 * been reconciled. This file deliberately does not pretend that the current
 * flat navigation already renders the P0-C group UI.
 *
 * Run: node --test tests/memory-navigation-p0c.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCALES = ['vi', 'en', 'zh', 'ja', 'es', 'fr'];

function read(rel) {
  return fs.readFileSync(path.join(REPO, rel), 'utf8');
}

function readLocale(locale) {
  return JSON.parse(
    read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`),
  );
}

const GROUPS = {
  Core: ['memories', 'blocks', 'blocks-editor', 'v2'],
  Knowledge: ['graph', 'verbatim', 'notes'],
  'Evolution & History': ['v3', 'v5', 'timeline'],
  'Advanced Engines': ['letta', 'v10', 'v11', 'v11-panel'],
};

const TABS = [
  { id: 'memories', testId: 'memory-tab-memories', labelKey: 'memory.tabMemories', defaultPanel: true },
  { id: 'blocks', testId: 'memory-tab-blocks', labelKey: 'memory.tabBlocks', panel: 'MemoryBlocksView' },
  { id: 'blocks-editor', testId: 'memory-tab-blocks-editor', labelKey: 'memory.tabBlocksEditor', panel: 'MemoryBlocksEditor' },
  { id: 'v2', testId: 'memory-tab-v2', labelKey: 'memory.tabV2', panel: 'MemoryV2View' },
  { id: 'graph', testId: 'memory-tab-graph', labelKey: 'memory.tabGraph', panel: 'GraphView' },
  { id: 'verbatim', testId: 'memory-tab-verbatim', labelKey: 'memory.tabVerbatim', panel: 'VerbatimMemoryView' },
  { id: 'notes', testId: 'memory-tab-notes', labelKey: 'memory.tabNotes', panel: 'MemoryNotesView' },
  { id: 'v3', testId: 'memory-tab-v3', labelKey: 'memory.tabV3', panel: 'MemoryV3View' },
  { id: 'v5', testId: 'memory-tab-v5', labelKey: 'memory.tabV5', panel: 'MemoryV5View' },
  { id: 'timeline', testId: 'memory-tab-timeline', labelKey: 'memory.tabTimeline', panel: 'MemoryTimelineView' },
  { id: 'letta', testId: 'memory-tab-letta', labelKey: 'memory.tabLetta', panel: 'MemoryLettaView' },
  { id: 'v10', testId: 'memory-tab-v10', labelKey: 'memory.tabV10', panel: 'MemoryV10View' },
  { id: 'v11', testId: 'memory-tab-v11', labelKey: 'memory.tabV11', panel: 'MemoryV11View' },
  { id: 'v11-panel', testId: 'memory-tab-v11-panel', labelKey: 'memory.tabV11Panel', panel: 'MemoryPanelV11' },
];

test('P0-C contract: four groups cover the 14 existing tabs exactly once', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(GROUPS).map(([name, tabs]) => [name, tabs.length])), {
    Core: 4,
    Knowledge: 3,
    'Evolution & History': 3,
    'Advanced Engines': 4,
  });

  const grouped = Object.values(GROUPS).flat();
  assert.equal(grouped.length, 14);
  assert.equal(new Set(grouped).size, 14, 'a tab must not appear in more than one group');
  assert.deepEqual([...grouped].sort(), TABS.map((tab) => tab.id).sort());
});

test('MemoryView: all 14 original tab values and button test IDs remain present', () => {
  const source = read('apps/desktop/src/renderer/components/MemoryView.tsx');
  const state = source.match(/const\s+\[tab,\s*setTab\]\s*=\s*useState<([^>]+)>\(/);
  assert.ok(state, 'MemoryView must retain its typed tab state');
  const stateValues = [...state[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.deepEqual([...stateValues].sort(), TABS.map((tab) => tab.id).sort());
  assert.match(source, /useState<[^>]+>\('memories'\)/, 'the existing default tab must remain memories');

  for (const tab of TABS) {
    const button = source.match(new RegExp(
      `<button\\b[\\s\\S]*?data-testid="${tab.testId}"[\\s\\S]*?<\\/button>`,
    ));
    assert.ok(button, `MemoryView missing button test ID ${tab.testId}`);
    assert.ok(
      button[0].includes(`setTab('${tab.id}')`),
      `button ${tab.testId} must select the original tab value ${tab.id}`,
    );
    assert.ok(
      button[0].includes(`t('${tab.labelKey}')`),
      `button ${tab.testId} must keep its existing localized label key ${tab.labelKey}`,
    );
  }
});

test('MemoryView: all non-default tabs retain their current component destinations', () => {
  const source = read('apps/desktop/src/renderer/components/MemoryView.tsx');
  for (const tab of TABS.filter((entry) => !entry.defaultPanel)) {
    assert.ok(source.includes(`tab === '${tab.id}'`), `missing selection branch for ${tab.id}`);
    assert.ok(source.includes(`<${tab.panel}`), `${tab.id} must keep its existing ${tab.panel} destination`);
  }
});

test('i18n: all 14 existing Memory tab labels are non-empty in all six locales', () => {
  const dictionaries = Object.fromEntries(LOCALES.map((locale) => [locale, readLocale(locale)]));
  const expected = TABS.map((tab) => tab.labelKey).sort();

  for (const locale of LOCALES) {
    const keys = Object.keys(dictionaries[locale]).filter((key) => key.startsWith('memory.tab')).sort();
    assert.deepEqual(keys, expected, `${locale}: Memory tab-label key set changed unexpectedly`);
    for (const key of expected) {
      assert.equal(typeof dictionaries[locale][key], 'string', `${locale} missing ${key}`);
      assert.ok(dictionaries[locale][key].trim() !== '', `${locale} has empty ${key}`);
    }
  }
});
