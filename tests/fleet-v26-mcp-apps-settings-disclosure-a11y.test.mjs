import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetV26McpAppsPanel.tsx', import.meta.url),
  'utf8',
);

test('Fleet v26 MCP Apps settings disclosure exposes expanded state and a persistent controlled region', () => {
  assert.ok(source.includes("import { useId, useMemo, useState } from 'react'"));
  assert.ok(source.includes('const settingsRegionId = useId();'));
  assert.ok(source.includes('aria-expanded={showSettings}'));
  assert.ok(source.includes('aria-controls={settingsRegionId}'));
  assert.ok(source.includes('id={settingsRegionId}'));
  assert.ok(source.includes('hidden={!showSettings}'));
  assert.ok(source.includes("style={{ display: showSettings ? 'block' : 'none' }}"));
  assert.ok(source.includes('onClick={() => setShowSettings((v) => !v)}'));
  assert.doesNotMatch(source, /\{showSettings \? \(/);
});

test('collapsing Fleet v26 MCP Apps settings preserves host updates and all settings controls', () => {
  for (const snippet of [
    'onSettingsChange?.({ ...settings, ...patch })',
    'checked={settings.appsEnabled}',
    'updateSettings({ appsEnabled: e.target.checked })',
    'value={settings.defaultPolicy}',
    "updateSettings({ defaultPolicy: e.target.value as FleetV26McpAppsSettingsView['defaultPolicy'] })",
    'settings.domainAllowlist.map((d) => (',
    'updateSettings({ domainAllowlist: settings.domainAllowlist.filter((x) => x !== d) })',
    'placeholder="example.com"',
    'updateSettings({ domainAllowlist: [...settings.domainAllowlist, d].sort() })',
    "t('fleet.v26.appsTrustSummary'",
  ]) {
    assert.ok(source.includes(snippet), 'existing settings behavior missing: ' + snippet);
  }
});
