/** Run Replay payload disclosure accessibility contract. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../apps/desktop/src/renderer/components/RunReplayView.tsx', import.meta.url), 'utf8');

test('Run Replay payload disclosure exposes its expanded state and event context', () => {
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes("aria-label={`${isOpen ? t('runlog.hidePayload') : t('runlog.showPayload')} — ${event.type} #${event.seq}`}"));
  assert.ok(source.includes('onClick={() => toggleExpanded(key)}'));
});

test('Run Replay payload remains rendered only while its event is expanded', () => {
  assert.ok(source.includes('{isOpen && ('));
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes('JSON.stringify(redactToolEventValue(event.payload), null, 2)'));
  assert.ok(!source.includes('JSON.stringify(event.payload, null, 2)'));
});
