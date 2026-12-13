import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ChannelsView.tsx', import.meta.url),
  'utf8',
);
const helperSource = readFileSync(
  new URL('../apps/desktop/src/renderer/components/toolEventRedaction.ts', import.meta.url),
  'utf8',
);

const compiledHelper = ts.transpileModule(helperSource, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiledHelper).toString('base64')}`;
const {
  redactToolEventValue,
  REDACTED_TOOL_EVENT_VALUE,
} = await import(helperUrl);

test('all Channels mutation and send failures pass through display-only credential redaction', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.match(source, /function safeErrorMessage\(error: unknown, fallback: string\): string/);
  assert.match(source, /const safeMessage = redactToolEventValue\(message\)/);

  const guardedErrors = source.match(
    /setError\(safeErrorMessage\(err, t\('channels\.[A-Za-z]+Error'\)\)\)/g,
  ) ?? [];
  assert.equal(guardedErrors.length, 8, 'queue, create, update, add, remove, move, delete and send errors are guarded');
  assert.doesNotMatch(source, /setError\(err instanceof Error \? err\.message/);
});

test('credential-bearing IPC error strings are redacted before display', () => {
  const credentials = [
    'Request failed: Bearer INLINE_BEARER_SECRET',
    'Provider rejected api_key=INLINE_CHANNEL_API_KEY',
    'https://alice:INLINE_URL_PASSWORD@mcp.example/resource',
    '-----BEGIN PRIVATE KEY-----\\nINLINE_PRIVATE_KEY_MATERIAL\\n-----END PRIVATE KEY-----',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'token ghp_123456789012345678901234567890123456',
  ];

  for (const message of credentials) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
});

test('ordinary localized fallbacks remain readable and redaction is display-only', () => {
  const fallback = 'Unable to update this channel. Please try again.';
  assert.equal(redactToolEventValue(fallback), fallback);

  const original = {
    Authorization: 'Bearer INLINE_NESTED_SECRET',
    message: 'A channel was updated.',
    inputTokens: 123,
    outputTokens: 45,
  };
  const displayed = redactToolEventValue(original);
  assert.deepEqual(displayed, {
    Authorization: REDACTED_TOOL_EVENT_VALUE,
    message: 'A channel was updated.',
    inputTokens: 123,
    outputTokens: 45,
  });
  assert.equal(original.Authorization, 'Bearer INLINE_NESTED_SECRET');
});
