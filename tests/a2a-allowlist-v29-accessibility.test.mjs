import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/A2aAllowlistV29Panel.tsx', import.meta.url),
  'utf8',
);

test('A2A allowlist disclosure exposes its state and controls a persistent details region', () => {
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes('aria-controls={`a2a-allowlist-details-${entry.peerId}`}'));
  assert.ok(source.includes('id={`a2a-allowlist-details-${entry.peerId}`}'));
  assert.ok(source.includes('hidden={!isOpen}'));
  assert.ok(source.includes("display: isOpen ? 'grid' : 'none'"));
  assert.doesNotMatch(source, /\{isOpen && \(\s*<dl/);
  assert.ok(source.includes('onClick={() => setExpanded(isOpen ? null : entry.peerId)}'));
});

test('A2A allowlist Resume, Suspend and Remove actions identify their peer', () => {
  assert.ok(source.includes("aria-label={`${t('fleet.v29.resume')} — ${entry.peerId}`}"));
  assert.ok(source.includes("aria-label={`${t('fleet.v29.suspend')} — ${entry.peerId}`}"));
  assert.ok(source.includes("aria-label={`${t('fleet.v29.removeFromAllowlist')} — ${entry.peerId}`}"));
  assert.ok(source.includes('onClick={() => onResume(entry.peerId)}'));
  assert.ok(source.includes('onClick={() => onSuspend(entry.peerId)}'));
  assert.ok(source.includes('onClick={() => onRemove(entry.peerId)}'));
  assert.ok(source.includes("{t('fleet.v29.resume')}"));
  assert.ok(source.includes("{t('fleet.v29.suspend')}"));
  assert.ok(source.includes("{t('fleet.v29.removeFromAllowlist')}"));
});
