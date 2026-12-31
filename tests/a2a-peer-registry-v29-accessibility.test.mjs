import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/A2aPeerRegistryV29Panel.tsx', import.meta.url),
  'utf8',
);

test('A2A peer disclosure exposes its expanded state and controls the matching detail region', () => {
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes('aria-controls={`a2a-peer-details-${peer.peerId}`}'));
  assert.ok(source.includes('id={`a2a-peer-details-${peer.peerId}`}'));
  assert.ok(source.includes('hidden={!isOpen}'));
  assert.ok(source.includes("display: isOpen ? 'grid' : 'none'"));
  assert.doesNotMatch(source, /\{isOpen && \(\s*<dl/);
  assert.ok(source.includes('onClick={() => setExpanded(isOpen ? null : peer.peerId)}'));
});

test('A2A peer Verify and Remove actions have peer-specific accessible names', () => {
  assert.ok(source.includes("aria-label={`${t('fleet.v29.verifyCard')} — ${peer.name} (${peer.peerId})`}"));
  assert.ok(source.includes("aria-label={`${t('fleet.v29.removePeer')} — ${peer.name} (${peer.peerId})`}"));
  assert.ok(source.includes('onClick={() => onVerifyPeer(peer.peerId)}'));
  assert.ok(source.includes('onClick={() => onRemovePeer(peer.peerId)}'));
  assert.ok(source.includes("{t('fleet.v29.verifyCard')}"));
  assert.ok(source.includes("{t('fleet.v29.removePeer')}"));
});
