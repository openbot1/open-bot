import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  redactToolEventValue,
  REDACTED_TOOL_EVENT_VALUE,
} from '../apps/desktop/src/renderer/components/toolEventRedaction.ts';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

test('Workbench tool argument and result output are redacted only for display', () => {
  const chat = read('../apps/desktop/src/renderer/components/ChatView.tsx');
  assert.ok(chat.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(chat.includes('JSON.stringify(redactToolEventValue(ev.call.args ?? ev.call.arguments ?? ev.call), null, 2)'));
  assert.ok(chat.includes('const safeResult = redactToolEventValue(ev.result)'));
  assert.ok(chat.includes('JSON.stringify(safeResult, null, 2)'));
  assert.doesNotMatch(chat, /JSON\.stringify\(ev\.call\.args \?\? ev\.call\.arguments \?\? ev\.call, null, 2\)/);
  assert.doesNotMatch(chat, /typeof ev\.result === 'string' \? ev\.result : JSON\.stringify\(ev\.result, null, 2\)/);
});

test('Agent Teams V3 redacts free-form agent logs, task titles, challenges and conversation before display', () => {
  const teams = read('../apps/desktop/src/renderer/components/AgentTeamsV3View.tsx');
  assert.ok(teams.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(teams.includes('String(redactToolEventValue(pane.currentTaskTitle))'));
  assert.ok(teams.includes("String(redactToolEventValue(pane.logLines.slice(-5).map((l) => l.line).join('\\n')))"));
  assert.ok(teams.includes('String(redactToolEventValue(selected.challengeSummary))'));
  assert.ok(teams.includes('String(redactToolEventValue(c.taskTitle))'));
  assert.ok(teams.includes('String(redactToolEventValue(c.body))'));
  assert.ok(teams.includes('String(redactToolEventValue(entry.body))'));
  assert.ok(teams.includes('String(redactToolEventValue(d.teamName))'));
  assert.ok(teams.includes('String(redactToolEventValue(selected.teamName))'));
  assert.ok(teams.includes('String(redactToolEventValue(selected.goal))'));
  assert.ok(teams.includes('String(redactToolEventValue(b.name))'));
  assert.ok(teams.includes('String(redactToolEventValue(b.currentTaskTitle))'));
  assert.ok(teams.includes('String(redactToolEventValue(pane.name))'));
  assert.ok(teams.includes('String(redactToolEventValue(c.challengerName))'));
  assert.ok(teams.includes('String(redactToolEventValue(c.targetName))'));
  assert.ok(teams.includes('String(redactToolEventValue(entry.fromName))'));
  assert.ok(teams.includes('String(redactToolEventValue(s.sessionId))'));
  assert.ok(teams.includes('String(redactToolEventValue(s.teamName))'));
  assert.ok(teams.includes('String(redactToolEventValue(w))'));
  assert.doesNotMatch(teams, /<pre className="agent-teams-v3-pane-log">\{pane\.logLines/);
  assert.doesNotMatch(teams, /\{c\.body\}/);
  assert.doesNotMatch(teams, /\{entry\.body\}/);
});


test('Agent Teams v1 and v2 redact teammate summaries, errors, mailbox and review text', () => {
  const v1 = read('../apps/desktop/src/renderer/components/AgentTeamsView.tsx');
  const v2 = read('../apps/desktop/src/renderer/components/AgentTeamsV2View.tsx');
  for (const source of [v1, v2]) {
    assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
    assert.ok(source.includes('String(redactToolEventValue(task.resultSummary))'));
    assert.ok(source.includes('String(redactToolEventValue(task.error))'));
    assert.ok(source.includes('String(redactToolEventValue(m.body))'));
    assert.ok(source.includes('String(redactToolEventValue(m.fromName))'));
    assert.ok(source.includes('String(redactToolEventValue(m.name))'));
    assert.ok(source.includes('String(redactToolEventValue(m.specialty))'));
    assert.ok(source.includes('String(redactToolEventValue(error))'));
    assert.doesNotMatch(source, /\$\{task\.resultSummary\}/);
    assert.doesNotMatch(source, /\$\{task\.error\}/);
  }
  assert.ok(v1.includes('String(redactToolEventValue(task.title))'));
  assert.match(
    v1,
    /redactToolEventValue\(\s*m\.currentTaskId/,
    'the teammate current-task title must use the same display-only redaction path as the task list',
  );
  assert.ok(
    v1.includes("redactToolEventValue(m.partition ?? m.worktreePath ?? '—')"),
    'workspace and partition labels must not bypass display-only credential redaction',
  );
  assert.ok(v1.includes('String(redactToolEventValue(s.name))'));
  assert.ok(v1.includes('String(redactToolEventValue(s.leadName))'));
  assert.ok(v1.includes('String(redactToolEventValue(selected.goal))'));
  assert.ok(v1.includes('String(redactToolEventValue(teammateName(m.toId)))'));
  assert.ok(v2.includes('String(redactToolEventValue(d.teamName))'));
  assert.ok(v2.includes('String(redactToolEventValue(selected.goal))'));
  assert.ok(v2.includes('String(redactToolEventValue(m.currentTaskTitle))'));
  assert.ok(v2.includes('String(redactToolEventValue(lock.taskTitle))'));
  assert.ok(v2.includes("String(redactToolEventValue(fork.artifacts.join(', ')))"));
  assert.ok(v2.includes('String(redactToolEventValue(fork.resultSummary))'));
  assert.ok(v2.includes('String(redactToolEventValue(fork.task))'));
  assert.ok(v2.includes('String(redactToolEventValue(review.feedback))'));
  assert.ok(v2.includes('String(redactToolEventValue(e.message))'));
  assert.doesNotMatch(v2, /\{review\.feedback\}/);
  assert.doesNotMatch(v2, /\{e\.message\}/);
});

test('shared display helper masks credential fields without mutating execution data', () => {
  const original = { headers: { Authorization: 'Bearer INLINE_BEARER_SECRET', 'x-api-key': 'INLINE_KEY_SECRET' }, message: 'normal status' };
  const safe = redactToolEventValue(original);
  assert.deepEqual(safe, {
    headers: { Authorization: REDACTED_TOOL_EVENT_VALUE, 'x-api-key': REDACTED_TOOL_EVENT_VALUE },
    message: 'normal status',
  });
  assert.equal(original.headers.Authorization, 'Bearer INLINE_BEARER_SECRET');
});
