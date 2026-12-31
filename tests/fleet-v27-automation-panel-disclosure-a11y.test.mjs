import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetV27AutomationPanel.tsx', import.meta.url),
  'utf8',
);

test('Fleet v27 automation template disclosures expose expanded state and persistent controlled regions', () => {
  assert.ok(source.includes("import { useId, useMemo, useState } from 'react'"));
  assert.ok(source.includes('const disclosureBaseId = useId();'));
  assert.ok(source.includes('encodeURIComponent(tpl.id)'));
  assert.ok(source.includes('aria-expanded={expandedId === tpl.id}'));
  assert.ok(source.includes('aria-controls={'));
  assert.ok(source.includes('id={'));
  assert.ok(source.includes('hidden={expandedId !== tpl.id}'));
  assert.ok(source.includes("style={{ display: expandedId === tpl.id ? 'block' : 'none' }}"));
  assert.ok(source.includes('onClick={() => setExpandedId(expandedId === tpl.id ? null : tpl.id)}'));
  assert.ok(!source.includes('{expandedId === tpl.id ? ('));
});

test('Fleet v27 template disclosure preserves the existing detail, suggestion and automation surfaces', () => {
  for (const snippet of [
    'view.templates.map((tpl) => (',
    "t('fleet.v27.category.",
    'tpl.description',
    'tpl.defaultCron',
    "t('fleet.v27.templateId')",
    "t('fleet.v27.defaultCron')",
    'view.suggestions.map((s) => (',
    'view.automations.map((a) => (',
    'view.dueNow.length',
    'formatTime(a.nextRunAtMs, t)',
    'formatTime(a.lastRunAtMs, t)',
  ]) {
    assert.ok(source.includes(snippet), 'existing automation panel content missing: ' + snippet);
  }
});
