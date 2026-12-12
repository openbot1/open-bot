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

test('Run Replay run selection uses a native button with selected state', () => {
  const rowStart = runList.indexOf('<li');
  const rowEnd = runList.indexOf('>', rowStart);
  const rowOpening = runList.slice(rowStart, rowEnd + 1);
  const buttonStart = runList.indexOf('<button', rowEnd);
  const buttonEnd = runList.indexOf('</button>', buttonStart);
  const button = runList.slice(buttonStart, buttonEnd);
  assert.ok(rowStart >= 0 && rowEnd > rowStart, 'run row must exist');
  assert.ok(!rowOpening.includes('onClick='), 'list item is not the interactive control');
  assert.ok(buttonStart > rowEnd && buttonEnd > buttonStart, 'native button must be nested in the run row');
  assert.ok(button.includes('aria-pressed={run.runId === selectedRunId}'));
  assert.ok(button.includes('onClick={() => setSelectedRunId(run.runId)}'));
  assert.ok(!button.includes('<div'), 'button content must not contain flow-content div elements');
  assert.ok(!button.includes('</div>'), 'button content must not close flow-content div elements');
});

test('Run Replay selector keeps the selected-row style and run metadata', () => {
  assert.ok(runList.includes("borderColor: run.runId === selectedRunId ? '#0369a1' : undefined"));
  assert.ok(runList.includes('statusLabel(t, run.status)'));
  assert.ok(runList.includes("t('runlog.runStats'"));
  assert.ok(runList.includes('formatTime(run.startedAt)'));
});
