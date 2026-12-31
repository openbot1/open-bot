import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetV26SkillPackPanel.tsx', import.meta.url),
  'utf8',
);

test('Fleet v26 skill pack disclosures expose state and keep per-skill regions mounted', () => {
  assert.ok(source.includes("import { useId, useMemo, useState } from 'react'"));
  assert.ok(source.includes('const disclosureBaseId = useId();'));
  assert.ok(source.includes('const detailsId = `${disclosureBaseId}-skill-${encodeURIComponent(m.name)}`;'));
  assert.ok(source.includes('aria-expanded={open}'));
  assert.ok(source.includes('aria-controls={detailsId}'));
  assert.ok(source.includes('<div id={detailsId} hidden={!open}'));
  assert.ok(source.includes("style={{ display: open ? 'block' : 'none', marginTop: 8 }}"));
  assert.ok(source.includes('onClick={() => void openSkill(m.name)}'));
  assert.ok(!source.includes('{open ? ('));
});

test('opening a skill still loads and caches its body lazily without changing metadata filtering', () => {
  for (const snippet of [
    'const q = query.trim().toLowerCase();',
    'view.metadata.filter(',
    'm.name.includes(q)',
    'm.description.toLowerCase().includes(q)',
    'm.triggers.some((tr) => tr.includes(q))',
    'if (openName === name)',
    'if (bodies[name] !== undefined || !onLoadBody) return;',
    'setLoading(name);',
    'const body = await onLoadBody(name);',
    'if (body !== null) setBodies((prev) => ({ ...prev, [name]: body }));',
    'loading === m.name',
    't(\'fleet.v26.skillBodyUnavailable\')',
    'm.allowedTools.join(\', \')',
  ]) {
    assert.ok(source.includes(snippet), 'existing skill pack behavior missing: ' + snippet);
  }
});
