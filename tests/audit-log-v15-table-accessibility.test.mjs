/** Focused semantic table checks for the Fleet v15 audit log. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/AuditLogV15Panel.tsx'), 'utf8');

test('Audit Log v15 table has a localized accessible name', () => {
  assert.ok(source.includes("<table aria-label={t('fleetV15.auditTitle')}>"));
});

test('Audit Log v15 column headers explicitly scope their columns', () => {
  const start = source.indexOf('<thead>');
  const end = source.indexOf('</thead>', start);
  assert.ok(start >= 0 && end > start, 'table header section must exist');
  const headerSection = source.slice(start, end);
  assert.equal((headerSection.match(/<th scope="col">/g) ?? []).length, 7);
  assert.equal((headerSection.match(/<th>/g) ?? []).length, 0);
});
