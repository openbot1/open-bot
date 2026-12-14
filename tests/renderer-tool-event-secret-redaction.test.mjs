import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import {
  redactToolEventValue,
  REDACTED_TOOL_EVENT_VALUE,
} from '../apps/desktop/src/renderer/components/toolEventRedaction.ts';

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
    'MISTRAL_API_KEY=MISTRAL_ENV_SECRET_MATERIAL_123456',
    'AZURE_OPENAI_API_KEY=AZURE_ENV_SECRET_MATERIAL_123456',
    'Authorization: Bearer TEXT_HEADER_SECRET_MATERIAL',
    'jwt=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzZWNyZXQifQ.signature-material-123456',

  ];

  for (const value of values) {
    assert.equal(redactToolEventValue(value), REDACTED_TOOL_EVENT_VALUE);
  }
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


test('Run Replay applies display redaction before rendering stored event payloads', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/RunReplayView.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes('JSON.stringify(redactToolEventValue(event.payload), null, 2)'));
  assert.ok(!source.includes('JSON.stringify(event.payload, null, 2)'));
});

test('ChatView applies display redaction to both tool arguments and tool results', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/ChatView.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes('JSON.stringify(redactToolEventValue(ev.call.args ?? ev.call.arguments ?? ev.call), null, 2)'));
  assert.ok(source.includes('const safeResult = redactToolEventValue(ev.result)'));
  assert.ok(source.includes("typeof safeResult === 'string' ? safeResult : JSON.stringify(safeResult, null, 2)"));
});


test('Event Stream applies display redaction to retained event payload previews', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/EventStreamView.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes('JSON.stringify(redactToolEventValue(event.payload)).slice(0, 300)'));
  assert.ok(!source.includes('JSON.stringify(event.payload).slice(0, 300)'));
});


test('AG-UI Activity Feed redacts credential-like tool output previews before display', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/agui/ActivityFeed.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { redactToolEventValue } from '../toolEventRedaction';"));
  assert.ok(source.includes('String(redactToolEventValue(item.title))'));
  assert.ok(source.includes('String(redactToolEventValue(item.detail))'));
  assert.ok(source.includes('String(redactToolEventValue(item.text))'));
  assert.ok(source.includes('String(redactToolEventValue(item.outputPreview))'));
  assert.ok(source.includes('JSON.stringify(redactToolEventValue(item.state), null, 2)'));
  assert.ok(!source.includes('<p>{item.detail}</p>'));
  assert.ok(!source.includes('<p>{item.text}</p>'));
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
  assert.equal(redacted.deeplyNested.a.b.c.d, '[nested content omitted]');
});


test('Run Replay redacts one-line event summaries as well as expanded payloads', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/RunReplayView.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes('function safeDisplayString(value: unknown): string'));
  assert.ok(source.includes("redactToolEventValue(value)"));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['outputPreview']), 200)"));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['firstError']), 300)"));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['message']), 300)"));
  assert.ok(!source.includes("truncateDisplay(asString(p['outputPreview']), 200)"));
  assert.ok(!source.includes("truncateDisplay(asString(p['firstError']), 300)"));
});


test('EventLog redacts one-line harness summaries before rendering', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/EventLogView.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("String(redactToolEventValue(summarize(entry)))"));
  assert.ok(!source.includes('<strong>{summarize(entry)}</strong>'));
});

test('EventLog time-travel redacts last text, step summaries and expanded payloads', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/EventLogViewer.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes('String(redactToolEventValue(state.lastText))'));
  assert.ok(source.includes('String(redactToolEventValue(timeTravelStepLabel(entry)))'));
  assert.ok(source.includes('JSON.stringify(redactToolEventValue(entry.payload), null, 2)'));
  assert.ok(!source.includes('{JSON.stringify(entry.payload, null, 2)}'));
});


test('Event Stream sanitizes load errors before display', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/renderer/components/EventStreamView.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes("setError(String(redactToolEventValue((err as Error).message || t('eventStream.loadError'))))"));
  assert.ok(!source.includes("setError((err as Error).message || t('eventStream.loadError'))"));
});
