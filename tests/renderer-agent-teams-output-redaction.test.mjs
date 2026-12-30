import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function source(path) {
  return readFileSync(new URL(path, import.meta.url), 'utf8');
}

test('Agent Teams v1 and v2 sanitize task summaries, errors, mailbox and review text', () => {
  const v1 = source('../apps/desktop/src/renderer/components/AgentTeamsView.tsx');
  const v2 = source('../apps/desktop/src/renderer/components/AgentTeamsV2View.tsx');
  for (const file of [v1, v2]) {
    assert.ok(file.includes("import { redactToolEventValue } from './toolEventRedaction';"));
    assert.ok(file.includes('String(redactToolEventValue(task.resultSummary))'));
    assert.ok(file.includes('String(redactToolEventValue(task.error))'));
  }
  assert.ok(v1.includes('String(redactToolEventValue(m.body))'));
  assert.ok(v2.includes('String(redactToolEventValue(fork.resultSummary))'));
  assert.ok(v2.includes('String(redactToolEventValue(m.body))'));
  assert.ok(v2.includes('String(redactToolEventValue(review.feedback))'));
  assert.ok(v2.includes('String(redactToolEventValue(e.message))'));
});

test('Agent Teams v3 reuses the established display-only Run Replay redactor for free-form text', () => {
  const v3 = source('../apps/desktop/src/renderer/components/AgentTeamsV3View.tsx');
  assert.ok(v3.includes("import { REDACTED_RUN_REPLAY_VALUE, redactRunReplayValue } from './runReplayRedaction';"));
  assert.ok(v3.includes('function displayTeamText(value: string): string'));
  assert.ok(v3.includes('const safeValue = redactRunReplayValue(value)'));
  assert.ok(v3.includes('displayTeamText(line.line)'));
  assert.ok(v3.includes('displayTeamText(entry.body)'));
});

test('AG-UI Activity Feed sanitizes displayed text and structured state', () => {
  const feed = source('../apps/desktop/src/renderer/components/agui/ActivityFeed.tsx');
  assert.ok(feed.includes("import { redactToolEventValue } from '../toolEventRedaction';"));
  assert.ok(feed.includes('String(redactToolEventValue(item.title))'));
  assert.ok(feed.includes('String(redactToolEventValue(item.detail))'));
  assert.ok(feed.includes('String(redactToolEventValue(item.text))'));
  assert.ok(feed.includes('String(redactToolEventValue(item.outputPreview))'));
  assert.ok(feed.includes("item.argKeys.map((key) => String(redactToolEventValue(key, key))).join(', ')"));
  assert.ok(!feed.includes("item.argKeys.join(', ')"), 'argument keys must not bypass display redaction');
  assert.ok(feed.includes('JSON.stringify(redactToolEventValue(item.state), null, 2)'));
  assert.ok(!feed.includes('<p>{item.outputPreview}</p>'));
  assert.ok(feed.includes('item.title,') && feed.includes('item.outputPreview ??'));
});
