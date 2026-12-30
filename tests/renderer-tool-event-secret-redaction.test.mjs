import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const redactionHelperUrl = new URL(
  '../apps/desktop/src/renderer/components/toolEventRedaction.ts',
  import.meta.url,
);

if (!existsSync(redactionHelperUrl)) {
  test(
    'renderer tool-event redaction regression suite is deferred until its helper ships',
    {
      skip: 'The display-only renderer redaction helper is not present on this base; the full assertions run automatically when it is added.',
    },
    () => {},
  );
} else {
  const helperBarrel = readFileSync(redactionHelperUrl, 'utf8');
  assert.ok(
    helperBarrel.includes("redactRunReplayValue as redactToolEventValue")
      && helperBarrel.includes("from './runReplayRedaction'"),
    'tool-event redaction barrel keeps the named exports bound to the shared Run Replay sanitizer',
  );
  const implementationBundle = await build({
    entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/runReplayRedaction.ts', import.meta.url))],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node24',
    write: false,
  });
  const implementationUrl = 'data:text/javascript;base64,' + Buffer.from(implementationBundle.outputFiles[0].contents).toString('base64');
  const {
    redactRunReplayValue: redactToolEventValue,
    REDACTED_RUN_REPLAY_VALUE: REDACTED_TOOL_EVENT_VALUE,
  } = await import(implementationUrl);

test('tool-event display redacts secret keys and nested credential values without mutating source data', () => {
  const original = {
    headers: {
      Authorization: 'Bearer INLINE_BEARER_SECRET',
      'x-api-key': 'INLINE_HEADER_SECRET',
      accept: 'application/json',
    },
    nested: [{
      password: 'two word password',
      pwd: 'INLINE_PWD_FIELD_SECRET',
      apiToken: 'INLINE_API_TOKEN_SECRET',
      awsAccessKeyId: 'AKIAABCDEFGHIJKLMNOP',
      auth: 'INLINE_AUTH_SECRET',
      visible: 'public text',
    }],
    command: 'curl --header "api_key=INLINE_COMMAND_SECRET"',
    signature: 'SIGNATURE_FIELD_SECRET',
    sig: 'SIG_FIELD_SECRET',
  };

  const redacted = redactToolEventValue(original);

  assert.deepEqual(redacted, {
    headers: {
      Authorization: REDACTED_TOOL_EVENT_VALUE,
      'x-api-key': REDACTED_TOOL_EVENT_VALUE,
      accept: 'application/json',
    },
    nested: [{
      password: REDACTED_TOOL_EVENT_VALUE,
      pwd: REDACTED_TOOL_EVENT_VALUE,
      apiToken: REDACTED_TOOL_EVENT_VALUE,
      awsAccessKeyId: REDACTED_TOOL_EVENT_VALUE,
      auth: REDACTED_TOOL_EVENT_VALUE,
      visible: 'public text',
    }],
    command: REDACTED_TOOL_EVENT_VALUE,
    signature: REDACTED_TOOL_EVENT_VALUE,
    sig: REDACTED_TOOL_EVENT_VALUE,
  });
  assert.ok(!JSON.stringify(redacted).includes('INLINE_BEARER_SECRET'));
  assert.ok(!JSON.stringify(redacted).includes('INLINE_HEADER_SECRET'));
  assert.ok(!JSON.stringify(redacted).includes('INLINE_COMMAND_SECRET'));
  assert.equal(original.headers.Authorization, 'Bearer INLINE_BEARER_SECRET');
});

test('tool-event display redacts common provider tokens and private-key blocks in free-form text', () => {
  const values = [
    'token ghp_123456789012345678901234567890123456',
    'Hugging Face hf_' + 'H'.repeat(32),
    'AWS secret AWS_SECRET_ACCESS_KEY=AWS_SECRET_MATERIAL_123456',
    'https://alice:URL_PASSWORD_SECRET@mcp.example/resource?X-Amz-Credential=AWS_PRESIGNED_CREDENTIAL_SECRET&X-Amz-Signature=AWS_PRESIGNED_SIGNATURE_SECRET&view=summary',
    'https://mcp.example/resource?X-Amz-Credential=AWS_PRESIGNED_CREDENTIAL_ONLY&X-Amz-Signature=AWS_PRESIGNED_SIGNATURE_ONLY&view=summary',
    'AWS_SESSION_TOKEN=AWS_SESSION_TOKEN_SECRET_MATERIAL',
    'X-Amz-Security-Token: AWS_HEADER_SESSION_TOKEN_SECRET',
    '-----BEGIN PRIVATE KEY-----\nPRIVATE_MATERIAL\n-----END PRIVATE KEY-----',
    "password: 'a multi word secret'",
    'pwd=INLINE_PWD_ASSIGNMENT_SECRET',
    '?key = QUERY_KEY_SPACE_SECRET_123',
    'key=BARE_KEY_ASSIGNMENT_SECRET_123',
    'secretKey=CAMEL_SECRET_KEY_123',
    'clientSecret=CLIENT_SECRET_CAMEL_123',
    'accessToken=ACCESS_TOKEN_CAMEL_123',
    'sessionId=SESSION_ID_CAMEL_123',
  ];

  for (const value of values) {
    assert.equal(redactToolEventValue(value), REDACTED_TOOL_EVENT_VALUE);
  }
});

test('tool-event display redacts bare and camelCase key assignments', () => {
  const assignments = [
    '?key = QUERY_KEY_SECRET',
    'key = BARE_KEY_SECRET',
    'secretKey=CAMEL_SECRET_KEY',
    'clientSecret=CAMEL_CLIENT_SECRET',
    'accessToken=CAMEL_ACCESS_TOKEN',
    'sessionId=CAMEL_SESSION_ID',
  ];
  for (const value of assignments) {
    assert.equal(redactToolEventValue(value), REDACTED_TOOL_EVENT_VALUE, value);
  }
  assert.deepEqual(
    redactToolEventValue({ key: 'OBJECT_KEY_SECRET', publicKey: 'public-label' }),
    { key: REDACTED_TOOL_EVENT_VALUE, publicKey: 'public-label' },
  );
});

test('tool-event display preserves ordinary author metadata and auth prose', () => {
  const readable = {
    author: 'Ada Lovelace',
    authorName: 'Ada Lovelace',
    message: 'auth: required',
    note: 'The author can inspect this local run.',
  };

  assert.deepEqual(redactToolEventValue(readable), readable);
  assert.equal(redactToolEventValue('auth: required'), 'auth: required');
  assert.equal(redactToolEventValue('publicKey=public-label'), 'publicKey=public-label');
});

test('tool-event display redacts Slack and Discord webhook URLs', () => {
  const webhookValues = [
    'Slack incoming webhook: https://hooks.slack.com/services/T00000000/B00000000/abcdefghijklmnopqrstuv',
    'Discord webhook: https://discord.com/api/webhooks/123456789012345/abcdefghijklmnopqrstuvwx',
  ];

  for (const value of webhookValues) {
    assert.equal(redactToolEventValue(value), REDACTED_TOOL_EVENT_VALUE, value);
  }
});

test('tool-event display fails closed on partial PEM private-key markers', () => {
  const partialPem = '-----BEGIN PRIVATE KEY-----\\nPARTIAL_PRIVATE_KEY_MATERIAL';
  const partialRsaPem = '-----BEGIN RSA PRIVATE KEY-----\\nPARTIAL_RSA_PRIVATE_KEY_MATERIAL';
  assert.equal(
    redactToolEventValue({ command: partialPem }).command,
    REDACTED_TOOL_EVENT_VALUE,
    'a truncated PEM with no END marker must still be redacted',
  );
  assert.equal(
    redactToolEventValue('log fragment: ' + partialRsaPem),
    REDACTED_TOOL_EVENT_VALUE,
    'partial RSA private-key fragments must fail closed in free-form text',
  );
});

test('tool-event result display preserves ordinary text and non-secret data', () => {
  const result = {
    status: 'success',
    rows: 3,
    message: 'Completed without errors.',
    files: ['README.md', 'src/index.ts'],
  };

  assert.deepEqual(redactToolEventValue(result), result);
  assert.equal(redactToolEventValue('plain tool output'), 'plain tool output');
});


test('Run Replay applies the established display redactor before rendering stored event payloads', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/RunReplayView.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { redactRunReplayValue } from './runReplayRedaction';"));
  assert.ok(source.includes('function safeDisplayPayload(value: unknown): unknown'));
  assert.ok(source.includes('JSON.stringify(safeDisplayPayload(event.payload), null, 2)'));
  assert.ok(!source.includes('JSON.stringify(event.payload, null, 2)'));
});

test('ChatView applies display redaction to both tool arguments and tool results', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/ChatView.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes('redactToolEventValue(ev.call.args ?? ev.call.arguments ?? ev.call)'));
  assert.ok(
    source.includes('JSON.stringify(redactToolEventValue(ev.call.args ?? ev.call.arguments ?? ev.call), null, 2)') ||
    source.includes('const safeArguments = JSON.stringify('),
    'tool arguments are rendered only from redacted data, whether inline or shared with a copy action',
  );
  assert.ok(source.includes('redactToolEventValue(ev.result)'));
  assert.ok(
    source.includes('const safeResult = redactToolEventValue(ev.result)') ||
    source.includes('const safeResult = ev.result === undefined ? undefined : redactToolEventValue(ev.result)'),
    'tool results are redacted before display in either inline or shared-copy form',
  );
  assert.ok(
    source.includes("typeof safeResult === 'string' ? safeResult : JSON.stringify(safeResult, null, 2)") ||
    (source.includes('const safeResultText = safeResult === undefined') && source.includes('JSON.stringify(safeResult, null, 2)')) ,
    'tool result display serializes only the already-redacted value, inline or shared with a copy control',
  );
});


test('Event Stream uses the established renderer payload redactor before previews', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/EventStreamView.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes('redactRunReplayPayload(event.payload)'));
  assert.ok(source.includes('eventPayloadPreview(redactRunReplayPayload(event.payload))'));
  assert.ok(!source.includes('eventPayloadPreview(event.payload)'));
});


test('AG-UI Activity Feed redacts credential-like tool output previews before display', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/agui/ActivityFeed.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { redactToolEventValue } from '../toolEventRedaction';"));
  assert.ok(source.includes('String(redactToolEventValue(item.outputPreview))'));
  assert.ok(source.includes('JSON.stringify(redactToolEventValue(item.state), null, 2)'));
  assert.ok(!source.includes('<p>{item.outputPreview}</p>'));
  assert.ok(!source.includes('JSON.stringify(item.state, null, 2)'));
});


test('tool-event display matches core secret-key coverage without hiding token usage counters', () => {
  const original = {
    sessionId: 'SESSION_ID_SECRET_123456',
    privateMaterial: 'PRIVATE_FIELD_SECRET_123456',
    tokenValue: 'TOKEN_FIELD_SECRET_123456',
    nested: { sessionCookie: 'SESSION_COOKIE_SECRET_123456' },
    inputTokens: 123,
    outputTokens: 456,
  };
  assert.deepEqual(redactToolEventValue(original), {
    sessionId: REDACTED_TOOL_EVENT_VALUE,
    privateMaterial: REDACTED_TOOL_EVENT_VALUE,
    tokenValue: REDACTED_TOOL_EVENT_VALUE,
    nested: { sessionCookie: REDACTED_TOOL_EVENT_VALUE },
    inputTokens: 123,
    outputTokens: 456,
  });
  assert.deepEqual(original, {
    sessionId: 'SESSION_ID_SECRET_123456',
    privateMaterial: 'PRIVATE_FIELD_SECRET_123456',
    tokenValue: 'TOKEN_FIELD_SECRET_123456',
    nested: { sessionCookie: 'SESSION_COOKIE_SECRET_123456' },
    inputTokens: 123,
    outputTokens: 456,
  }, 'display redaction must not mutate the original tool event');
});


test('EventLog applies display redaction to retained harness event payloads', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/EventLogView.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes('JSON.stringify(redactToolEventValue(entry.payload), null, 2)'));
  assert.ok(!source.includes('JSON.stringify(entry.payload, null, 2)'));
});


test('tool-event display bounds nested payload depth and array size like core sanitization', () => {
  const largeArray = Array.from({ length: 60 }, (_, index) => ({ index }));
  const deeplyNested = { a: { b: { c: { d: { sessionId: 'TOO_DEEP_SESSION_SECRET' } } } } };
  const redacted = redactToolEventValue({ largeArray, deeplyNested });

  assert.equal(redacted.largeArray.length, 50, 'display arrays are capped at the core sanitizer limit');
  assert.deepEqual(redacted.largeArray[0], { index: 0 });
  assert.deepEqual(redacted.largeArray[49], { index: 49 });
  assert.equal(redacted.deeplyNested.a.b.c, '[nested content omitted]', 'the depth-limit node itself is replaced');
});


test('Run Replay redacts one-line event summaries as well as expanded payloads', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/RunReplayView.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes('function safeDisplayString(value: unknown): string'));
  assert.ok(source.includes("redactRunReplayValue(value)"));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['outputPreview']), 200)"));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['firstError']), 300)"));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['message']), 300)"));
  assert.ok(!source.includes("truncateDisplay(asString(p['outputPreview']), 200)"));
  assert.ok(!source.includes("truncateDisplay(asString(p['firstError']), 300)"));
});


test('Agent Teams v1 and v2 redact teammate summaries, errors, mailbox and review text', () => {
  const v1 = readFileSync(
    new URL('../apps/desktop/src/renderer/components/AgentTeamsView.tsx', import.meta.url),
    'utf8',
  );
  const v2 = readFileSync(
    new URL('../apps/desktop/src/renderer/components/AgentTeamsV2View.tsx', import.meta.url),
    'utf8',
  );
  for (const source of [v1, v2]) {
    assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
    assert.ok(source.includes('String(redactToolEventValue(task.resultSummary))'));
    assert.ok(source.includes('String(redactToolEventValue(task.error))'));
    assert.ok(source.includes('String(redactToolEventValue(m.body))'));
  }
  assert.ok(v2.includes('String(redactToolEventValue(fork.resultSummary))'));
  assert.ok(v2.includes('String(redactToolEventValue(review.feedback))'));
  assert.ok(!v1.includes('${task.resultSummary}'));
  assert.ok(!v2.includes('${task.error}'));
});


test('Agent Teams v3 reuses the established display-only Run Replay redactor for free-form text', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/AgentTeamsV3View.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { REDACTED_RUN_REPLAY_VALUE, redactRunReplayValue } from './runReplayRedaction';"));
  assert.ok(source.includes('function displayTeamText(value: string): string'));
  assert.ok(source.includes('const safeValue = redactRunReplayValue(value)'));
  assert.ok(source.includes('displayTeamText(line.line)'));
  assert.ok(source.includes('displayTeamText(entry.body)'));
});

test('EventLog sanitizes retained summaries, payloads and load errors before display', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/EventLogView.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes("setError(String(redactToolEventValue(e instanceof Error ? e.message : t('eventlog.loadError'))))"));
  assert.ok(source.includes('String(redactToolEventValue(summarize(entry)))'));
  assert.ok(source.includes('JSON.stringify(redactToolEventValue(entry.payload), null, 2)'));
  assert.ok(!source.includes('setError(e instanceof Error ? e.message : t(\'eventlog.loadError\'))'));
});

test('EventLog time-travel sanitizes summary labels and expanded payloads', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/EventLogViewer.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes('String(redactToolEventValue(state.lastTool))'));
  assert.ok(source.includes('String(redactToolEventValue(state.lastText)).slice(0, 200)'));
  assert.ok(source.includes('String(redactToolEventValue(timeTravelStepLabel(entry)))'));
  assert.ok(source.includes('JSON.stringify(redactToolEventValue(entry.payload), null, 2)'));
});

test('AG-UI Generative UI redacts all visible fields while preserving original answer values', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/agui/GenerativeUi.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { redactToolEventValue } from '../toolEventRedaction';"));
  assert.ok(source.includes("function displayString(value: string, key = ''): string"));
  assert.ok(source.includes('displayString(request.title)'));
  assert.ok(source.includes('displayString(request.description)'));
  assert.ok(source.includes('displayString(option.label)'));
  assert.ok(source.includes('displayString(option.hint)'));
  assert.ok(source.includes('displayString(field.label)'));
  assert.ok(source.includes('displayString(field.placeholder)'));
  assert.ok(source.includes('type={field.sensitive === true ? \'password\' : \'text\'}'));
  assert.ok(source.includes('displayString(option, field.name)'));
  assert.ok(source.includes('const safeValue = redactToolEventValue(value, column.key)'));
  assert.ok(source.includes('displayJson(request.response)'));
  assert.ok(source.includes('onAnswer(request.componentId, { ...values }, \'submit\')'));
  assert.ok(source.includes('{ selected: multi ? selected : selected[0] }'));
});

test('AG-UI sensitive select options mask labels but preserve original answer values', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/agui/GenerativeUi.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes('<option key={option} value={option}>'));
  assert.ok(source.includes('{displayString(option, field.name)}'));
  assert.ok(source.includes("onAnswer(request.componentId, { ...values }, 'submit')"));
  assert.equal(
    redactToolEventValue('opaque-vault-credential-value-without-known-prefix', 'apiKey'),
    REDACTED_TOOL_EVENT_VALUE,
    'sensitive field names redact option labels even without a recognizable token shape',
  );
  assert.equal(
    redactToolEventValue('Production', 'environment'),
    'Production',
    'ordinary select option labels remain readable',
  );
});

test('GenUI real-renderer fixture exercises credential-bearing card text without replacing submitted values', () => {
  const fixture = readFileSync(
    new URL('./fixtures/tool-event-redaction-visual-harness.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(fixture.includes('GENUI_INTERNAL_OPTION_VALUE_123456'));
  assert.ok(fixture.includes('GENUI_FORM_DEFAULT_SECRET_123456'));
  assert.ok(fixture.includes('GENUI_RESPONSE_SECRET_123456'));
  assert.ok(fixture.includes('recordGenUiAnswer'));
});


}
