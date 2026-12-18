import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  redactToolEventValue,
  REDACTED_TOOL_EVENT_VALUE,
} from '../apps/desktop/src/renderer/components/toolEventRedaction.ts';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

test('run-history display redaction masks nested credential fields and token-like text without mutating source', () => {
  const original = {
    headers: { Authorization: 'Bearer INLINE_BEARER_SECRET', 'x-api-key': 'INLINE_API_KEY_SECRET', accept: 'application/json' },
    nested: [{ password: 'MULTI WORD SECRET', sessionToken: 'SESSION_SECRET_123456', visible: 'ordinary output' }],
    command: 'curl --header "api_key=INLINE_COMMAND_SECRET"',
    inputTokens: 123,
    outputTokens: 456,
  };
  const safe = redactToolEventValue(original);
  assert.deepEqual(safe, {
    headers: { Authorization: REDACTED_TOOL_EVENT_VALUE, 'x-api-key': REDACTED_TOOL_EVENT_VALUE, accept: 'application/json' },
    nested: [{ password: REDACTED_TOOL_EVENT_VALUE, sessionToken: REDACTED_TOOL_EVENT_VALUE, visible: 'ordinary output' }],
    command: REDACTED_TOOL_EVENT_VALUE,
    inputTokens: 123,
    outputTokens: 456,
  });
  assert.equal(original.headers.Authorization, 'Bearer INLINE_BEARER_SECRET');
  assert.equal(redactToolEventValue('ordinary status output'), 'ordinary status output');
});

test('Event Stream sanitizes payload previews, run titles and errors before renderer display', () => {
  const source = read('../apps/desktop/src/renderer/components/EventStreamView.tsx');
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes('JSON.stringify(redactToolEventValue(event.payload)).slice(0, 300)'));
  assert.ok(source.includes('String(redactToolEventValue(run.title ?? run.runId.slice(0, 8)))'));
  assert.ok(source.includes("setError(String(redactToolEventValue((err as Error).message || t('eventStream.loadError'))))"));
  assert.doesNotMatch(source, /JSON\.stringify\(event\.payload\)\.slice\(0, 300\)/);
  assert.doesNotMatch(source, /setError\(\(err as Error\)\.message/);
});

test('Run Replay sanitizes event summaries, expanded payloads, replay text, run titles and errors', () => {
  const source = read('../apps/desktop/src/renderer/components/RunReplayView.tsx');
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes('function safeDisplayString(value: unknown): string'));
  assert.ok(source.includes("safeDisplayString(p['title'])"));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['text']), 300)"));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['outputPreview']), 200)"));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['firstError']), 300)"));
  assert.ok(source.includes("safeDisplayString(p['reason'])"));
  assert.ok(source.includes("safeDisplayString(p['finalText'])"));
  assert.ok(source.includes("safeDisplayString(p['message'])"));
  assert.ok(source.includes('JSON.stringify(redactToolEventValue(event.payload), null, 2)'));
  assert.ok(source.includes("prompt: safeDisplayString(replay.prompt || '—')"));
  assert.ok(source.includes('{safeDisplayString(e)}</li>'));
  assert.equal((source.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 5);
  assert.doesNotMatch(source, /JSON\.stringify\(event\.payload, null, 2\)/);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
});
