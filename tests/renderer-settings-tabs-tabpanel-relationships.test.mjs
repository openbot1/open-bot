import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const tabBar = readFileSync(
  new URL('../apps/desktop/src/renderer/components/SettingsTabBar.tsx', import.meta.url),
  'utf8',
);
const settingsView = readFileSync(
  new URL('../apps/desktop/src/renderer/components/SettingsView.tsx', import.meta.url),
  'utf8',
);

test('each Settings tab controls a matching, named tabpanel', () => {
  assert.match(tabBar, /id=\{\x60settings-tab-\$\{tab\.id\}\x60\}/);
  assert.match(tabBar, /aria-controls=\{\x60settings-tabpanel-\$\{tab\.id\}\x60\}/);
  assert.match(tabBar, /role="tab"/);
  assert.match(tabBar, /aria-selected=\{activeTab === tab\.id\}/);

  assert.match(settingsView, /SETTINGS_TABS\.map\(\(tab\) => \(/);
  assert.match(settingsView, /id=\{\x60settings-tabpanel-\$\{tab\.id\}\x60\}/);
  assert.match(settingsView, /role="tabpanel"/);
  assert.match(settingsView, /aria-labelledby=\{\x60settings-tab-\$\{tab\.id\}\x60\}/);
  assert.match(settingsView, /tabIndex=\{0\}/);
});

test('inactive and search-mode panels remain addressable but hidden without mounting inactive tab content', () => {
  assert.match(
    settingsView,
    /hidden=\{Boolean\(matched\) \|\| activeTab !== tab\.id\}/,
    'all tabpanel IDs remain in the DOM while only the active non-search panel is shown',
  );
  assert.match(
    settingsView,
    /!matched && activeTab === tab\.id \? renderTab\(tab\.id\) : null/,
    'inactive and search-mode tabpanels do not mount duplicate settings sections',
  );
  assert.match(
    settingsView,
    /\{matched \? \([\s\S]*?renderTab\(tab\.id, ids\)[\s\S]*?\) : null\}/,
    'search results continue to render independently of the selected tabpanel',
  );
});
