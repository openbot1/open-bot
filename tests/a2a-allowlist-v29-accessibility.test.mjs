/**
 * Focused renderer accessibility contract for the A2A v29 allowlist.
 *
 * These source checks complement (but do not replace) runtime accessibility
 * tree verification in Electron.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(
  path.join(root, 'apps/desktop/src/renderer/components/A2aAllowlistV29Panel.tsx'),
  'utf8',
);

test('A2A allowlist disclosure exposes its expanded state', () => {
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes('onClick={() => setExpanded(isOpen ? null : entry.peerId)}'));
});

test('A2A allowlist actions identify the peer they affect', () => {
  assert.ok(source.includes("aria-label={`${t('fleet.v29.resume')} — ${entry.peerId}`}"));
  assert.ok(source.includes("aria-label={`${t('fleet.v29.suspend')} — ${entry.peerId}`}"));
  assert.ok(source.includes("aria-label={`${t('fleet.v29.removeFromAllowlist')} — ${entry.peerId}`}"));
});
