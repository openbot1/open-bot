/** Focused source-contract checks for Run Replay payload disclosure controls. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/RunReplayView.tsx'), 'utf8');

test('Run Replay payload disclosure exposes its expanded state and event context', () => {
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes("aria-label={`${isOpen ? t('runlog.hidePayload') : t('runlog.showPayload')} — ${event.type} #${event.seq}`}"));
  assert.ok(source.includes('onClick={() => toggleExpanded(key)}'));
});

test('Run Replay payload is still rendered only while its event is expanded', () => {
  assert.ok(source.includes('{isOpen && ('));
  assert.ok(source.includes('JSON.stringify(event.payload, null, 2)'));
});
