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

test('shared display helper masks credential fields without mutating execution data', () => {
  const original = { headers: { Authorization: 'Bearer INLINE_BEARER_SECRET', 'x-api-key': 'INLINE_KEY_SECRET' }, message: 'normal status' };
  const safe = redactToolEventValue(original);
  assert.deepEqual(safe, {
    headers: { Authorization: REDACTED_TOOL_EVENT_VALUE, 'x-api-key': REDACTED_TOOL_EVENT_VALUE },
    message: 'normal status',
  });
  assert.equal(original.headers.Authorization, 'Bearer INLINE_BEARER_SECRET');
});


test('display redaction preserves ordinary author and OAuth metadata keys', () => {
  const original = {
    author: 'Ada Lovelace',
    authorName: 'Ada',
    oauthProvider: 'local',
    authorization: 'Bearer AUTHORIZATION_SECRET',
    authToken: 'AUTH_TOKEN_SECRET',
    auth_header: 'BASIC_AUTH_SECRET',
  };
  const safe = redactToolEventValue(original);
  assert.deepEqual(safe, {
    author: 'Ada Lovelace',
    authorName: 'Ada',
    oauthProvider: 'local',
    authorization: REDACTED_TOOL_EVENT_VALUE,
    authToken: REDACTED_TOOL_EVENT_VALUE,
    auth_header: REDACTED_TOOL_EVENT_VALUE,
  });
  assert.equal(original.authorization, 'Bearer AUTHORIZATION_SECRET', 'display sanitization must not mutate source data');
});


test('display redaction masks Slack and Discord webhook URLs plus free-form Google OAuth tokens', () => {
  const slackToken = ['abcdefghijkl', 'mnopqrstuvwx'].join('');
  const discordToken = ['abcdefghijklmnopqrstuvwxyz1234', '567890ABCDEFGHIJKLMNOPQRSTUVWXYZ_-'].join('');
  const googleToken = ['ya29.', 'a0AfH6SM_fake_access_token_material_for_tests'].join('');
  const original = {
    slackEndpoint: 'delivery failed: https://hooks.slack.com/services/T00000000/B00000000/' + slackToken,
    discordEndpoint: 'https://discord.com/api/webhooks/123456789012345678/' + discordToken,
    diagnostic: 'Google OAuth token ' + googleToken,
    normalUrl: 'https://example.com/docs',
  };
  const safe = redactToolEventValue(original);
  assert.deepEqual(safe, {
    slackEndpoint: REDACTED_TOOL_EVENT_VALUE,
    discordEndpoint: REDACTED_TOOL_EVENT_VALUE,
    diagnostic: REDACTED_TOOL_EVENT_VALUE,
    normalUrl: 'https://example.com/docs',
  });
  assert.equal(original.slackEndpoint.includes('hooks.slack.com'), true);
  assert.equal(original.discordEndpoint.includes('/api/webhooks/'), true);
  assert.equal(original.diagnostic.includes('ya29.'), true);
});
