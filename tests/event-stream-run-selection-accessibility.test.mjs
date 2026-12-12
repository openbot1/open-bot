/** Focused source-contract checks for EventStream run filter selection state. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/EventStreamView.tsx'), 'utf8');

test('EventStream run filter buttons expose their selected state', () => {
  assert.ok(source.includes('aria-pressed={selectedRunIds.includes(run.runId)}'));
  assert.ok(source.includes("className={selectedRunIds.includes(run.runId) ? 'btn' : 'btn secondary'}"));
  assert.ok(source.includes('onClick={() => toggleRun(run.runId)}'));
});
