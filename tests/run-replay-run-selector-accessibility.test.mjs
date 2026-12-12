/** Regression checks for keyboard-operable Run Replay run selection. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/RunReplayView.tsx'), 'utf8');
const listStart = source.indexOf('{runs.map((run) => (');
const timelineStart = source.indexOf('{/* Event timeline', listStart);
const runList = source.slice(listStart, timelineStart);

test('Run Replay run selection uses native keyboard-operable buttons', () => {
  assert.ok(runList.includes('<button\\n                  type="button"'));
  assert.ok(runList.includes('aria-pressed={run.runId === selectedRunId}'));
  assert.ok(runList.includes('onClick={() => setSelectedRunId(run.runId)}'));
  assert.ok(!runList.includes('<li\\n                key={run.runId}\\n                onClick='));
});

test('Run Replay selection button preserves the existing selected-row context', () => {
  assert.ok(runList.includes("borderColor: run.runId === selectedRunId ? '#0369a1' : undefined"));
  assert.ok(runList.includes('statusLabel(t, run.status)'));
  assert.ok(runList.includes("t('runlog.runStats'"));
});
