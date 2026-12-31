import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetV28BudgetPanel.tsx', import.meta.url),
  'utf8',
);

test('Fleet v28 budget row disclosures expose state and keep uniquely controlled details mounted', () => {
  assert.ok(source.includes("import { useId, useState } from 'react'"));
  assert.ok(source.includes('const disclosureBaseId = useId();'));
  assert.ok(source.includes('const detailsId = \`${disclosureBaseId}-budget-\${encodeURIComponent(row.conversationId)}\`;'));
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes('aria-controls={detailsId}'));
  assert.ok(source.includes('<div id={detailsId} hidden={!isOpen}'));
  assert.ok(source.includes("style={{ display: isOpen ? 'block' : 'none' }}"));
  assert.ok(source.includes('onClick={() => setExpanded(isOpen ? null : row.conversationId)}'));
  assert.ok(!source.includes('{isOpen && ('));
});

test('Fleet v28 budget disclosure keeps the meter and session detail values unchanged', () => {
  for (const snippet of [
    'role="meter"',
    'aria-valuenow={row.capUsd === null ? undefined : Math.min(100, pct)}',
    'aria-valuemin={0}',
    'aria-valuemax={100}',
    'row.costUsd.toFixed(4)',
    'row.inputTokens.toLocaleString()',
    'row.outputTokens.toLocaleString()',
    'row.capUsd.toFixed(2)',
    'row.percentUsed === null ?',
    'row.remainingUsd === null ?',
    'row.blockedRecords > 0',
    'view.alerts.map((a) => (',
    'view.today.totalCostUsd.toFixed(4)',
  ]) {
    assert.ok(source.includes(snippet), 'existing budget behavior missing: ' + snippet);
  }
});
