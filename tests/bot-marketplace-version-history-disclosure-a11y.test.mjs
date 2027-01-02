import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/BotMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Bot Marketplace version history exposes expanded state and a persistent entry-specific region', () => {
  assert.ok(source.includes("import { useCallback, useEffect, useId, useRef, useState } from 'react'"));
  assert.ok(source.includes('const versionsDisclosureBaseId = useId();'));
  assert.ok(source.includes('aria-expanded={expandedVersionsId === entry.id}'));
  assert.ok(source.includes("aria-label={`${t('botMarketplace.versions')}: ${entry.name}`}"));
  assert.ok(source.includes('aria-controls={`${versionsDisclosureBaseId}-versions-${encodeURIComponent(entry.id)}`}'));
  assert.ok(source.includes('id={`${versionsDisclosureBaseId}-versions-${encodeURIComponent(entry.id)}`}'));
  assert.ok(source.includes('hidden={expandedVersionsId !== entry.id}'));
  assert.ok(source.includes("display: expandedVersionsId === entry.id ? 'block' : 'none'"));
  assert.ok(!source.includes('{expandedVersionsId === entry.id && ('));
});

test('Bot Marketplace keeps lazy version loading/cache and version details unchanged', () => {
  for (const snippet of [
    'async function handleToggleVersions(entry: MarketplaceV2EntryView)',
    'setExpandedVersionsId(entry.id);',
    'if (versionsByEntry[entry.id]) return;',
    "'marketplace-v3:versions'",
    "'listMarketplaceEntryVersions'",
    'if (mountedRef.current && versions) setVersionsByEntry((prev) => ({ ...prev, [entry.id]: versions }));',
    'if (mountedRef.current) setVersionsByEntry((prev) => ({ ...prev, [entry.id]: [] }));',
    "t('botMarketplace.noVersions')",
    'versionsByEntry[entry.id] ?? []',
    'new Date(v.at).toLocaleDateString()',
    'v.changelog',
  ]) {
    assert.ok(source.includes(snippet), 'existing version-history behavior missing: ' + snippet);
  }
  assert.ok(source.includes('onClick={() => void handleToggleVersions(entry)}'));
});
