import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/PluginStoreV19View.tsx', import.meta.url),
  'utf8',
);

test('Plugin Store v19 disclosure exposes expanded state and controls a persistent row', () => {
  assert.ok(source.includes("import { Fragment, useId, useMemo, useState } from 'react'"));
  assert.ok(source.includes('const disclosureBaseId = useId();'));
  assert.ok(source.includes('const detailId = `${disclosureBaseId}-plugin-${encodeURIComponent(p.pluginId)}`;'));
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes('aria-controls={detailId}'));
  assert.ok(source.includes('id={detailId}'));
  assert.ok(source.includes('hidden={!isOpen}'));
  assert.ok(source.includes("style={{ display: isOpen ? 'table-row' : 'none' }}"));
  assert.ok(!source.includes('{expandedId === p.pluginId ? ('));
});

test('Plugin Store v19 keeps the complete plugin detail content and actions intact', () => {
  for (const snippet of [
    "t('pluginV19.tools')",
    "p.tools.join(', ') || '—'",
    "t('pluginV19.dependsOn')",
    "p.dependsOn.join(', ') || '—'",
    "t('pluginV19.lastReason')",
    '{p.lastReason}',
    'p.dependencyErrors.length > 0',
    "t('pluginV19.dependencyErrors')",
    'p.dependencyErrors.map((e) => (',
    'onClick={() => props.onApprovePermission?.(p.pluginId, p.unapprovedPermissions[0])}',
    'onClick={() => props.onEnable?.(p.pluginId)}',
    'onClick={() => props.onDisable?.(p.pluginId)}',
    'onClick={() => props.onUninstall?.(p.pluginId)}',
  ]) {
    assert.ok(source.includes(snippet), 'existing Plugin Store behavior missing: ' + snippet);
  }
  assert.ok(source.includes('<td colSpan={6}>'));
  assert.ok(source.includes('<Fragment key={p.pluginId}>'));
});
