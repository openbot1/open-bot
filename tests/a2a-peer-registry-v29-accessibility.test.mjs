/**
 * Focused renderer accessibility contract for the A2A v29 peer registry.
 *
 * These source-contract checks are deliberately independent of Electron and
 * the built core. Runtime accessibility-tree validation remains required.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(
  path.join(root, 'apps/desktop/src/renderer/components/A2aPeerRegistryV29Panel.tsx'),
  'utf8',
);

test('A2A peer registry disclosure exposes its expanded state', () => {
  assert.match(source, /aria-expanded=\\{isOpen\\}/);
  assert.ok(source.includes('onClick={() => setExpanded(isOpen ? null : peer.peerId)}'));
});

test('A2A peer registry verify and remove actions identify their peer', () => {
  assert.ok(source.includes("aria-label={`\u0024{t('fleet.v29.verifyCard')} — \u0024{peer.name} (\u0024{peer.peerId})`}"));
  assert.ok(source.includes("aria-label={`\u0024{t('fleet.v29.removePeer')} — \u0024{peer.name} (\u0024{peer.peerId})`}"));
});
