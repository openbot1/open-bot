import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { REDACTED } from '@open-bot/core';
import { sanitizeToolEventPayload } from '../apps/desktop/src/main/toolEventSanitization.ts';

test('live tool-call payloads redact nested secret fields and known provider keys without mutation', () => {
  const knownSecret = 'provider-secret-material-123456';
  const original = {
    id: 'call-1',
    name: 'http_request',
    args: {
      url: 'https://api.example.test/v1',
      apiKey: 'INLINE_API_KEY_SECRET',
      headers: {
        Authorization: 'Bearer INLINE_BEARER_SECRET',
        accept: 'application/json',
      },
      query: `request using ${knownSecret}`,
      inputTokens: 123,
      nested: [{ sessionCookie: 'INLINE_SESSION_SECRET', visible: 'safe value' }],
    },
  };

  const safe = sanitizeToolEventPayload(original, [knownSecret]);

  assert.equal(safe.args.apiKey, REDACTED);
  assert.equal(safe.args.headers.Authorization, REDACTED);
  assert.equal(safe.args.headers.accept, 'application/json');
  assert.equal(safe.args.query, 'request using <redacted>');
  assert.equal(safe.args.inputTokens, 123);
  assert.equal(safe.args.nested[0].sessionCookie, REDACTED);
  assert.equal(safe.args.nested[0].visible, 'safe value');
  assert.deepEqual(original.args.headers, {
    Authorization: 'Bearer INLINE_BEARER_SECRET',
    accept: 'application/json',
  }, 'redaction must not mutate the original event');
});

test('live tool results redact bearer, provider-key and free-form credential patterns', () => {
  const safe = sanitizeToolEventPayload({
    callId: 'call-2',
    ok: false,
    output: [
      'Authorization: Bearer INLINE_RESULT_BEARER',
      'provider returned sk-ant-1234567890abcdef',
      'debug apiKey=INLINE_RESULT_API_KEY',
    ].join('\n'),
  });

  assert.doesNotMatch(safe.output, /INLINE_RESULT_BEARER|sk-ant-1234567890abcdef|INLINE_RESULT_API_KEY/);
  assert.match(safe.output, /Bearer <redacted>/);
  assert.match(safe.output, /<redacted>/);
});

test('live tool payloads stay bounded without applying the log-only 2 KB text limit', () => {
  const longPreview = 'x'.repeat(2_500);
  const wideArray = Array.from({ length: 60 }, (_, index) => index);
  const deeplyNested = { a: { b: { c: { d: { secretValue: 'too deep' } } } } };

  const safe = sanitizeToolEventPayload({ longPreview, wideArray, deeplyNested });

  assert.equal(safe.longPreview.length, 2_500);
  assert.equal(safe.wideArray.length, 50);
  assert.equal(safe.deeplyNested.a.b.c.d, '[nested content omitted]');
});

test('main process sanitizes tool-call, tool-result, approval and approval-webhook IPC surfaces', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/main/main.ts', import.meta.url),
    'utf8',
  );

  assert.ok(source.includes("import { sanitizeToolEventPayload } from './toolEventSanitization';"));
  assert.ok(source.includes("call: sanitizeToolEventPayload(event.payload, knownProviderKeys())"));
  assert.ok(source.includes("result: sanitizeToolEventPayload(event.payload, knownProviderKeys())"));
  assert.ok(source.includes('const safeCall = sanitizeToolEventPayload(payload.call, knownSecrets)'));
  assert.ok(source.includes('data: { botId, callId: payload.callId, call: safeCall }'));
});
