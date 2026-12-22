/** Run Replay run selector must remain keyboard operable and selected-state aware. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../apps/desktop/src/renderer/components/RunReplayView.tsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../apps/desktop/src/renderer/styles.css', import.meta.url), 'utf8');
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
  assert.ok(!button.includes('<div') && !button.includes('</div>'), 'button content must use phrasing elements');
});

test('Run Replay selector keeps the selected-row style and run metadata', () => {
  assert.match(
    runList,
    /className=\{`run-history-run-item\$\{run\.runId === selectedRunId \? ' is-selected' : ''\}`\}/,
  );
  assert.match(styles, /\.run-history-run-item\.is-selected\s*\{[^}]*border-color:\s*var\(--accent\)/s);
  assert.ok(runList.includes('statusLabel(t, run.status)'));
  assert.ok(runList.includes("t('runlog.runStats'"));
  assert.ok(runList.includes('formatTime(run.startedAt)'));
});
