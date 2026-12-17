import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { getSettingsTabForKey, SETTINGS_TABS } from '../apps/desktop/src/renderer/components/settings/settingsTabs.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');
const tabBar = read('apps/desktop/src/renderer/components/SettingsTabBar.tsx');
const settingsView = read('apps/desktop/src/renderer/components/SettingsView.tsx');

test('settings tabs expose a labelled tablist, selected tab and roving focus', () => {
  assert.ok(tabBar.includes('role="tablist"'));
  assert.ok(tabBar.includes("aria-label={t('settings.title')}"));
  assert.ok(tabBar.includes('role="tab"'));
  assert.ok(tabBar.includes('aria-selected={activeTab === tab.id}'));
  assert.ok(tabBar.includes('tabIndex={activeTab === tab.id ? 0 : -1}'));
  assert.ok(tabBar.includes('aria-controls={`settings-tabpanel-${tab.id}`}'));
});

test('settings panels are present and labelled by their owning tabs', () => {
  assert.ok(settingsView.includes('role="tabpanel"'));
  assert.ok(settingsView.includes('aria-labelledby={`settings-tab-${tab.id}`}'));
  assert.ok(settingsView.includes('id={`settings-tabpanel-${tab.id}`}'));
  assert.ok(settingsView.includes('hidden={activeTab !== tab.id}'));
});

test('settings tab keys wrap and support Home and End', () => {
  const ids = SETTINGS_TABS.map((tab) => tab.id);
  assert.equal(getSettingsTabForKey(ids[0], 'ArrowLeft'), ids.at(-1));
  assert.equal(getSettingsTabForKey(ids[0], 'ArrowRight'), ids[1]);
  assert.equal(getSettingsTabForKey(ids.at(-1), 'ArrowRight'), ids[0]);
  assert.equal(getSettingsTabForKey(ids.at(-1), 'ArrowLeft'), ids.at(-2));
  assert.equal(getSettingsTabForKey(ids[2], 'Home'), ids[0]);
  assert.equal(getSettingsTabForKey(ids[2], 'End'), ids.at(-1));
  assert.equal(getSettingsTabForKey(ids[2], 'Enter'), null);
});

test('search mode removes inactive tab controls and points the search field at results', () => {
  assert.ok(tabBar.includes('const searchActive = query.trim().length > 0'));
  assert.ok(tabBar.includes('{!searchActive && ('));
  assert.ok(tabBar.includes("aria-controls={searchActive ? 'settings-search-results'"));
  assert.ok(settingsView.includes('id="settings-search-results"'));
  assert.ok(settingsView.includes('role="region"'));
});
