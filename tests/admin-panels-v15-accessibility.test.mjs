/** Focused source-contract tests for the Admin v15 tab interface. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/AdminPanelsV15.tsx'), 'utf8');

test('Admin v15 tabs expose tablist, selection and panel relationships', () => {
  assert.ok(source.includes('role="tablist"'));
  assert.ok(source.includes('role="tab"'));
  assert.ok(source.includes('aria-selected={tab === tb.id}'));
  assert.ok(source.includes('aria-controls={`admin-v15-panel-${tb.id}`}'));
  assert.ok(source.includes('role="tabpanel"'));
  assert.ok(source.includes('hidden\n        />'));
  assert.ok(source.includes('aria-labelledby={`admin-v15-tab-${tab}`}'));
});

test('Admin v15 tabs support roving focus and standard horizontal tab keys', () => {
  assert.ok(source.includes("tabIndex={tab === tb.id ? 0 : -1}"));
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) assert.ok(source.includes("event.key === '" + key + "'"));
  assert.ok(source.includes('tabRefs.current[nextTab]?.focus()'));
});
