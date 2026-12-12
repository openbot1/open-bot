/** Focused source-contract checks for Fleet v28 runtime row disclosure. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/FleetV28RuntimePanel.tsx'), 'utf8');

test('Fleet v28 runtime disclosure exposes its current expanded state', () => {
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes('onClick={() => setExpanded(isOpen ? null : row.conversationId)}'));
  assert.ok(source.includes('const isOpen = expanded === row.conversationId;'));
});

test('Fleet v28 runtime details remain conditionally disclosed', () => {
  assert.ok(source.includes('{isOpen && ('));
  assert.ok(source.includes('<dt>{t(\'fleet.v28.cpu\')}</dt>'));
  assert.ok(source.includes('<dt>{t(\'fleet.v28.ram\')}</dt>'));
  assert.ok(source.includes('<dt>{t(\'fleet.v28.disk\')}</dt>'));
});
