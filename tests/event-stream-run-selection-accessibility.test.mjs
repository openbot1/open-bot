/** Event Stream run filter selected-state accessibility contract. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../apps/desktop/src/renderer/components/EventStreamView.tsx', import.meta.url), 'utf8');

test('EventStream run filter buttons expose their selected state', () => {
  assert.ok(source.includes('aria-pressed={selectedRunIds.includes(run.runId)}'));
  assert.ok(source.includes("className={`btn secondary event-stream-run-chip${selectedRunIds.includes(run.runId) ? ' is-selected' : ''}`}"));
  assert.ok(source.includes("selectedRunIds.includes(run.runId) ? ' is-selected' : ''"));
  assert.ok(source.includes('onClick={() => toggleRun(run.runId)}'));
});
