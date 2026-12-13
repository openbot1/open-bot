import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

test('Agent Teams v1 and v2 redact teammate summaries, errors, mailbox and review text', () => {
  const v1 = read('../apps/desktop/src/renderer/components/AgentTeamsView.tsx');
  const v2 = read('../apps/desktop/src/renderer/components/AgentTeamsV2View.tsx');
  for (const source of [v1, v2]) {
    assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
    assert.ok(source.includes('String(redactToolEventValue(task.resultSummary))'));
    assert.ok(source.includes('String(redactToolEventValue(task.error))'));
    assert.ok(source.includes('String(redactToolEventValue(m.body))'));
    assert.ok(!source.includes('${task.resultSummary}'));
    assert.ok(!source.includes('${task.error}'));
    assert.ok(!source.includes(': {m.body}'));
  }
  assert.ok(v2.includes('String(redactToolEventValue(fork.resultSummary))'));
  assert.ok(v2.includes('String(redactToolEventValue(review.feedback))'));
  assert.ok(!v2.includes('${fork.resultSummary}'));
  assert.ok(!v2.includes('{review.feedback}'));
  assert.ok(v2.includes('String(redactToolEventValue(e.message))'));
  assert.ok(!v2.includes('] {e.message}'));
});

test('Agent Teams v3 redacts challenge, conversation and agent log text before display', () => {
  const source = read('../apps/desktop/src/renderer/components/AgentTeamsV3View.tsx');
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes('redactToolEventValue(selected.challengeSummary)'));
  assert.ok(source.includes('redactToolEventValue(c.body)'));
  assert.ok(source.includes('redactToolEventValue(entry.body)'));
  assert.ok(source.includes("redactToolEventValue(pane.logLines.slice(-5).map((l) => l.line).join('\\n'))"));
  assert.ok(!source.includes(': {c.body}'));
  assert.ok(!source.includes(': {entry.body}'));
  assert.ok(!source.includes("pane.logLines.slice(-5).map((l) => l.line).join('\\n')}</pre>"));
});

test('Run Replay redacts one-line event summaries as well as expanded payloads', () => {
  const source = read('../apps/desktop/src/renderer/components/RunReplayView.tsx');
  assert.ok(source.includes('function safeDisplayString(value: unknown): string'));
  assert.ok(source.includes('redactToolEventValue(value)'));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['outputPreview']), 200)"));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['firstError']), 300)"));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['message']), 300)"));
  assert.ok(!source.includes("truncateDisplay(asString(p['outputPreview']), 200)"));
  assert.ok(!source.includes("truncateDisplay(asString(p['firstError']), 300)"));
});

test('EventLog and RunReplay errors are sanitized before renderer display', () => {
  const eventLog = read('../apps/desktop/src/renderer/components/EventLogView.tsx');
  const replay = read('../apps/desktop/src/renderer/components/RunReplayView.tsx');
  assert.ok(eventLog.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(replay.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal(
    (eventLog.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length,
    1,
    'EventLog resync error is redacted',
  );
  assert.equal(
    (replay.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length,
    5,
    'all RunReplay errors are redacted',
  );
  assert.doesNotMatch(eventLog, /setError\(e instanceof Error \? e\.message/);
  assert.doesNotMatch(replay, /setError\(e instanceof Error \? e\.message/);
});
