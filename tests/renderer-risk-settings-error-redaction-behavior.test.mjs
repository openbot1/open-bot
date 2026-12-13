import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// The repository's package scopes intentionally omit "type":"module".
// Transpile the TS source to an in-memory ESM module so this .mjs test does
// not depend on Node's package-scope interpretation of a .ts import.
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

test('Risk Settings display redaction masks credential keys and nested values without mutating input', () => {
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

test('Risk Settings display redaction masks provider tokens, URL credentials and private-key blocks', () => {
  const values = [
    'token ghp_123456789012345678901234567890123456',
    'Hugging Face hf_' + 'H'.repeat(32),
    'AWS_SESSION_TOKEN=AWS_SESSION_TOKEN_SECRET_MATERIAL',
    'X-Amz-Security-Token: AWS_HEADER_SESSION_TOKEN_SECRET',
    'https://alice:URL_PASSWORD_SECRET@mcp.example/resource?X-Amz-Credential=AWS_PRESIGNED_CREDENTIAL_SECRET&X-Amz-Signature=AWS_PRESIGNED_SIGNATURE_SECRET&view=summary',
    'https://mcp.example/resource?X-Amz-Credential=AWS_PRESIGNED_CREDENTIAL_ONLY&X-Amz-Signature=AWS_PRESIGNED_SIGNATURE_ONLY&view=summary',
    '-----BEGIN PRIVATE KEY-----\\nPRIVATE_MATERIAL\\n-----END PRIVATE KEY-----',
    "password: 'a multi word secret'",
    'pwd=INLINE_PWD_ASSIGNMENT_SECRET',
  ];

  for (const value of values) {
    assert.equal(redactToolEventValue(value), REDACTED_TOOL_EVENT_VALUE);
  }
});

test('Risk Settings display redaction preserves normal content and token usage counters', () => {
  const original = {
    status: 'success',
    rows: 3,
    message: 'Completed without errors.',
    files: ['README.md', 'src/index.ts'],
    sessionId: 'SESSION_ID_SECRET_123456',
    privateMaterial: 'PRIVATE_FIELD_SECRET_123456',
    tokenValue: 'TOKEN_FIELD_SECRET_123456',
    inputTokens: 123,
    outputTokens: 456,
  };

  const redacted = redactToolEventValue(original);
  assert.deepEqual(redacted, {
    status: 'success',
    rows: 3,
    message: 'Completed without errors.',
    files: ['README.md', 'src/index.ts'],
    sessionId: REDACTED_TOOL_EVENT_VALUE,
    privateMaterial: REDACTED_TOOL_EVENT_VALUE,
    tokenValue: REDACTED_TOOL_EVENT_VALUE,
    inputTokens: 123,
    outputTokens: 456,
  });
  assert.deepEqual(original, {
    status: 'success',
    rows: 3,
    message: 'Completed without errors.',
    files: ['README.md', 'src/index.ts'],
    sessionId: 'SESSION_ID_SECRET_123456',
    privateMaterial: 'PRIVATE_FIELD_SECRET_123456',
    tokenValue: 'TOKEN_FIELD_SECRET_123456',
    inputTokens: 123,
    outputTokens: 456,
  });
});

test('Risk Settings display redaction bounds nested depth and array size', () => {
  const largeArray = Array.from({ length: 60 }, (_, index) => ({ index }));
  const deeplyNested = { a: { b: { c: { d: { sessionId: 'TOO_DEEP_SESSION_SECRET' } } } } };
  const redacted = redactToolEventValue({ largeArray, deeplyNested });

  assert.equal(redacted.largeArray.length, 50);
  assert.deepEqual(redacted.largeArray[0], { index: 0 });
  assert.deepEqual(redacted.largeArray[49], { index: 49 });
  assert.equal(redacted.deeplyNested.a.b.c.d, '[nested content omitted]');
});
