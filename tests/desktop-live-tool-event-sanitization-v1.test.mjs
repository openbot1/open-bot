import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { REDACTED } from '@open-bot/core';
import { collectKnownVaultSecrets, extractStructuredSecretValues, sanitizeToolEventPayload, VAULT_SECRET_DISCOVERY_INCOMPLETE } from '../apps/desktop/src/main/toolEventSanitization.ts';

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
      query: 'request using ' + knownSecret,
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

test('live result keeps ordinary author fields while redacting authorization fields', () => {
  const safe = sanitizeToolEventPayload({
    authorName: 'Ada Lovelace',
    authorUsername: 'ada_dev',
    authorization: 'Bearer INLINE_AUTHORIZATION_SECRET',
    authToken: 'OPAQUE_AUTH_TOKEN_SECRET',
  });

  assert.equal(safe.authorName, 'Ada Lovelace');
  assert.equal(safe.authorUsername, 'ada_dev');
  assert.equal(safe.authorization, REDACTED);
  assert.equal(safe.authToken, REDACTED);
});

test('serialized OAuth TokenSets contribute their individual opaque tokens to redaction', () => {
  const stored = JSON.stringify({
    accessToken: 'opaque-access-token-value-123',
    refreshToken: 'opaque-refresh-token-value-456',
    idToken: 'opaque-id-token-value-789',
    tokenType: 'Bearer',
    scope: 'profile email',
    expiresAt: '2030-01-01T00:00:00.000Z',
  });
  const known = extractStructuredSecretValues(stored);

  assert.ok(known.includes('opaque-access-token-value-123'));
  assert.ok(known.includes('opaque-refresh-token-value-456'));
  assert.ok(known.includes('opaque-id-token-value-789'));
  assert.ok(!known.includes('Bearer'));
  assert.ok(!known.includes('profile email'));

  const safe = sanitizeToolEventPayload({
    access: 'opaque-access-token-value-123',
    refresh: 'opaque-refresh-token-value-456',
    ordinary: 'visible text',
  }, known);
  assert.equal(safe.access, REDACTED);
  assert.equal(safe.refresh, REDACTED);
  assert.equal(safe.ordinary, 'visible text');
});

test('live tool-call payloads cover pwd, AWS key id, signatures and sig properties', () => {
  const safe = sanitizeToolEventPayload({
    args: {
      pwd: 'INLINE_PWD_SECRET',
      awsAccessKeyId: 'AKIAABCDEFGHIJKLMNOP',
      signature: 'SIGNATURE_FIELD_SECRET',
      sig: 'SIG_FIELD_SECRET',
      safe: 'ordinary text',
    },
  });

  assert.deepEqual(safe.args, {
    pwd: REDACTED,
    awsAccessKeyId: REDACTED,
    signature: REDACTED,
    sig: REDACTED,
    safe: 'ordinary text',
  });
});

test('live tool results redact common provider tokens, signed URLs and private-key blocks', () => {
  const secretValues = [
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

  for (const value of secretValues) {
    assert.equal(sanitizeToolEventPayload(value), REDACTED, value);
  }

  const result = sanitizeToolEventPayload({
    callId: 'call-2',
    ok: false,
    output: 'Authorization: Bearer INLINE_RESULT_BEARER',
  });
  assert.equal(result.output, REDACTED);
});

test('live tool payloads stay bounded without applying the log-only 2 KB text limit', () => {
  const longPreview = 'x'.repeat(2_500);
  const wideArray = Array.from({ length: 60 }, (_, index) => index);
  const deeplyNested = { a: { b: { c: { d: { secretValue: 'too deep' } } } } };

  const safe = sanitizeToolEventPayload({ longPreview, wideArray, deeplyNested });

  assert.equal(safe.longPreview.length, 2_500);
  assert.equal(safe.wideArray.length, 50);
  assert.equal(safe.deeplyNested.a.b.c, '[nested content omitted]');
  assert.equal(safe.deeplyNested.a.b.c.d, undefined, 'values beyond the four-level bound are omitted');
});

test('token-count key exemptions apply only to finite numeric values', () => {
  const safe = sanitizeToolEventPayload({
    inputTokens: 123,
    outputTokens: 0,
    totalTokens: 'opaque-secret-not-a-token-count',
    tokensUsed: 'another-secret-shaped-string',
    tokensBefore: Number.POSITIVE_INFINITY,
    ordinary: 'visible',
  });

  assert.equal(safe.inputTokens, 123);
  assert.equal(safe.outputTokens, 0);
  assert.equal(safe.totalTokens, REDACTED, 'a string under a token-count key is not a numeric counter');
  assert.equal(safe.tokensUsed, REDACTED, 'all token-count exceptions require numeric values');
  assert.equal(safe.tokensBefore, REDACTED, 'non-finite numbers are not valid token counters');
  assert.equal(safe.ordinary, 'visible');
});

test('known redaction values cover stored and session-only credential namespaces without plaintext caching', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/main/main.ts', import.meta.url),
    'utf8',
  );
  const sanitizerSource = readFileSync(
    new URL('../apps/desktop/src/main/toolEventSanitization.ts', import.meta.url),
    'utf8',
  );
  const start = source.indexOf('const KNOWN_SECRET_NAMESPACES = [');
  const end = source.indexOf('/** Redact errors', start);
  const collector = source.slice(start, end);

  const helperStart = sanitizerSource.indexOf('export function collectKnownVaultSecrets(');
  const helperEnd = sanitizerSource.indexOf('function containsCredential', helperStart);
  const collectorHelper = sanitizerSource.slice(helperStart, helperEnd);
  assert.ok(collector.includes('collectKnownVaultSecrets(vault, KNOWN_SECRET_NAMESPACES)'), 'main process delegates to the injectable Vault collector');
  assert.ok(collectorHelper.includes('vault.listSecrets(namespace)'), 'collector includes session-only keys in known namespaces');
  assert.ok(collectorHelper.includes('vault.getSecret(namespace, id)'), 'collector reads values only for in-process redaction');
  assert.ok(!collectorHelper.includes('vault.listNamespaces()'), 'collector does not enumerate arbitrary/custom Vault namespaces');
  assert.ok(source.includes('if (knownSecrets.includes(VAULT_SECRET_DISCOVERY_INCOMPLETE)) return REDACTED;'), 'error text fails closed when Vault discovery is incomplete');
  assert.ok(collectorHelper.includes('vault.listSecrets(namespace)'), 'include session-only keys in the known credential namespaces');
  assert.ok(!collectorHelper.includes('vault.listNamespaces()'), 'do not scan arbitrary/custom Vault namespaces on every event');
  for (const namespace of ['acp', 'a2a', 'api', 'automation-webhook-keys', 'composio', 'connector', 'composio-oauth-refresh', 'composio-trigger-keys', 'gateway', 'github', 'media', 'media-keys', 'mcp', 'mcp-oauth', 'mcp-oauth-client', 'oauth', 'oauth-client', 'oauth-refresh', 'plugin', 'provider', 'service-account', 'session', 'slack-inbound-keys', 'webhook', 'x']) {
    assert.ok(collector.includes(`'${namespace}'`), `include the ${namespace} namespace for session-only secrets`);
  }
});

test('main process sanitizes streamed delta, progress and final summary before renderer IPC', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/main/main.ts', import.meta.url),
    'utf8',
  );
  const deltaStart = source.indexOf("case 'delta':");
  const toolCallStart = source.indexOf("case 'toolcall':", deltaStart);
  const deltaRoute = source.slice(deltaStart, toolCallStart);
  assert.ok(deltaRoute.includes('delta: sanitizeToolEventPayload(event.payload)'));
  assert.ok(!deltaRoute.includes('knownVaultSecrets()'), 'high-frequency deltas must not decrypt the Vault per token');

  const progressStart = source.indexOf("case 'progress':", toolCallStart);
  const summaryStart = source.indexOf("case 'summary':", progressStart);
  const runStateStart = source.indexOf("case 'run-state':", summaryStart);
  const progressRoute = source.slice(progressStart, summaryStart);
  const summaryRoute = source.slice(summaryStart, runStateStart);
  assert.ok(progressRoute.includes('sanitizeToolEventPayload(event.payload, knownVaultSecrets())'));
  assert.ok(summaryRoute.includes('sanitizeToolEventPayload(event.payload, knownVaultSecrets())'));
});

test('main process sanitizes tool-call, tool-result, approval and approval-webhook IPC surfaces', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/main/main.ts', import.meta.url),
    'utf8',
  );

  assert.ok(source.includes("import { collectKnownVaultSecrets, sanitizeToolEventPayload, VAULT_SECRET_DISCOVERY_INCOMPLETE } from './toolEventSanitization';"));
  assert.ok(source.includes("call: sanitizeToolEventPayload(event.payload, knownVaultSecrets())"));
  assert.ok(source.includes("result: sanitizeToolEventPayload(event.payload, knownVaultSecrets())"));
  assert.ok(source.includes('const safeCall = sanitizeToolEventPayload(payload.call, knownSecrets)'));
  assert.ok(source.includes('data: { botId, callId: payload.callId, call: safeCall }'));
});

test('main process sanitizes interrupt and voice tool-call payloads before IPC', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/main/main.ts', import.meta.url),
    'utf8',
  );
  const interruptStart = source.indexOf("case 'interrupt-needed':");
  const interruptEnd = source.indexOf("case 'mcp.elicitation-needed':", interruptStart);
  const interruptRoute = source.slice(interruptStart, interruptEnd);
  assert.ok(interruptRoute.includes('sanitizeToolEventPayload(payload.reason, knownSecrets)'));
  assert.ok(interruptRoute.includes('sanitizeToolEventPayload(payload.question, knownSecrets)'));
  assert.ok(interruptRoute.includes('sanitizeToolEventPayload(payload.toolCall, knownSecrets)'));
  assert.ok(!interruptRoute.includes('toolCall: payload.toolCall'));

  const voiceStart = source.indexOf('function forwardVoiceSessionEvent');
  const realtimeStart = source.indexOf('function forwardRealtimeSessionEvent');
  const voiceRoute = source.slice(voiceStart, realtimeStart);
  const realtimeEnd = source.indexOf('function realtimeProviderFor', realtimeStart);
  const realtimeRoute = source.slice(realtimeStart, realtimeEnd);
  assert.ok(voiceRoute.includes('sanitizeToolEventPayload(event.call, knownSecrets)'));
  assert.ok(voiceRoute.includes('sanitizeToolEventPayload(event.outcome, knownSecrets)'));
  assert.ok(realtimeRoute.includes('sanitizeToolEventPayload(event.call, knownVaultSecrets())'));
  assert.ok(voiceRoute.includes('message: sanitizeToolEventPayload(event.message, knownVaultSecrets())'));
  assert.ok(realtimeRoute.includes('message: sanitizeToolEventPayload(event.message, knownVaultSecrets())'));
});


test('main process sanitizes external permission, ask-user and MCP elicitation prompts before IPC', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/main/main.ts', import.meta.url),
    'utf8',
  );

  const permissionStart = source.indexOf("case 'harness.permission-needed':");
  const askStart = source.indexOf("case 'ask-user':");
  const elicitationStart = source.indexOf("case 'mcp.elicitation-needed':");
  const progressStart = source.indexOf("case 'progress':", elicitationStart);
  assert.ok(permissionStart >= 0 && askStart > permissionStart && elicitationStart > askStart && progressStart > elicitationStart);

  const permissionRoute = source.slice(permissionStart, askStart);
  assert.ok(permissionRoute.includes('sanitizeToolEventPayload(payload.detail, knownSecrets)'));
  assert.ok(!permissionRoute.includes('detail: payload.detail'));

  const askRoute = source.slice(askStart, elicitationStart);
  assert.ok(askRoute.includes('sanitizeToolEventPayload(payload.question, knownSecrets)'));
  assert.ok(askRoute.includes('sanitizeToolEventPayload(payload.options, knownSecrets)'));
  assert.ok(!askRoute.includes('question: payload.question'));
  assert.ok(!/options:\s*payload\.options\s*,/.test(askRoute), 'ask-user options must not be forwarded raw');

  const elicitationRoute = source.slice(elicitationStart, progressStart);
  assert.ok(elicitationRoute.includes('sanitizeToolEventPayload(payload.serverName, knownSecrets)'));
  assert.ok(elicitationRoute.includes('sanitizeToolEventPayload(payload.message, knownSecrets)'));
  assert.ok(elicitationRoute.includes('sanitizeToolEventPayload(payload.url, knownSecrets)'));
  assert.ok(elicitationRoute.includes('sanitizeToolEventPayload(payload.fields, knownSecrets)'));
  assert.ok(!/url:\s*payload\.url\s*,/.test(elicitationRoute), 'elicitation URL must not be forwarded raw');
  assert.ok(!/fields:\s*payload\.fields\s*,/.test(elicitationRoute), 'elicitation fields must not be forwarded raw');
});

test('live tool-event sanitization preserves __proto__ as data without changing the output prototype', () => {
  const payload = JSON.parse(
    '{"__proto__":{"apiKey":"INLINE_PROTO_API_KEY"},"constructor":{"prototype":{"sessionToken":"INLINE_CONSTRUCTOR_SESSION_TOKEN"}},"visible":"safe"}',
  );

  const safe = sanitizeToolEventPayload(payload);

  assert.equal(Object.getPrototypeOf(safe), Object.prototype, "payload keys must not change the sanitized object prototype");
  assert.equal(Object.hasOwn(safe, '__proto__'), true, '__proto__ must remain an ordinary own data property');
  assert.equal(safe['__proto__'].apiKey, REDACTED, 'nested credential-shaped fields still redact');
  assert.equal(safe.constructor.prototype.sessionToken, REDACTED, 'constructor/prototype payload fields remain data and are recursively sanitized');
  assert.equal(({}).polluted, undefined, 'sanitization must not pollute Object.prototype');
  assert.equal(safe.visible, 'safe');
});

test('structured screenshot JSON remains valid and preserves a bounded JPEG thumbnail', () => {
  const thumbnailBytes = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0xff, 0xd9]);
  const thumbnailBase64 = thumbnailBytes.toString('base64');
  const raw = JSON.stringify({
    ok: true,
    width: 1280,
    height: 720,
    thumbnailBase64,
    args: { apiKey: 'INLINE_SCREENSHOT_API_KEY' },
  });

  assert.ok(raw.length > 20_000 ? false : true, 'fixture is intentionally short before padding');
  const padded = JSON.stringify({
    ok: true,
    width: 1280,
    height: 720,
    thumbnailBase64,
    args: { apiKey: 'INLINE_SCREENSHOT_API_KEY', previewText: 'x'.repeat(20_500) },
  });
  const safeText = sanitizeToolEventPayload(padded);
  const safe = JSON.parse(safeText);

  assert.equal(safe.ok, true);
  assert.equal(safe.width, 1280);
  assert.equal(safe.height, 720);
  assert.equal(safe.thumbnailBase64, thumbnailBase64, 'valid bounded JPEG thumbnail bytes remain intact');
  assert.equal(safe.args.apiKey, REDACTED);
  assert.equal(safe.args.previewText.length, 20_000, 'ordinary long text retains the existing display cap');
});

test('structured result JSON above its bound is replaced rather than emitted as truncated invalid JSON', () => {
  const oversized = JSON.stringify({ output: 'x'.repeat(1_000_100) });
  assert.equal(sanitizeToolEventPayload(oversized), REDACTED);
});


test('incomplete Vault secret discovery redacts all string leaves while preserving bounded payload structure', () => {
  const original = {
    callId: 'opaque-call-id',
    name: 'http_request',
    ok: false,
    args: {
      url: 'https://api.example.test/v1',
      method: 'POST',
      nested: [{ prompt: 'potentially credential-bearing content', count: 2 }],
      inputTokens: 123,
    },
    values: ['first opaque string', 7, true],
  };

  const safe = sanitizeToolEventPayload(original, [
    'already-known-secret',
    VAULT_SECRET_DISCOVERY_INCOMPLETE,
  ]);

  assert.deepEqual(safe, {
    callId: REDACTED,
    name: REDACTED,
    ok: false,
    args: {
      url: REDACTED,
      method: REDACTED,
      nested: [{ prompt: REDACTED, count: 2 }],
      inputTokens: 123,
    },
    values: [REDACTED, 7, true],
  });
  assert.deepEqual(original, {
    callId: 'opaque-call-id',
    name: 'http_request',
    ok: false,
    args: {
      url: 'https://api.example.test/v1',
      method: 'POST',
      nested: [{ prompt: 'potentially credential-bearing content', count: 2 }],
      inputTokens: 123,
    },
    values: ['first opaque string', 7, true],
  }, 'fail-closed display sanitization must not mutate the original event');
});

test('incomplete Vault discovery still bounds arrays, depth and prototype-sensitive keys', () => {
  const wide = Array.from({ length: 60 }, (_, index) => ({ label: `value-${index}` }));
  const payload = JSON.parse(
    '{"__proto__":{"secret":"hidden"},"nested":{"a":{"b":{"c":{"d":"too deep"}}}},"wide":' +
      JSON.stringify(wide) + '}',
  );
  const safe = sanitizeToolEventPayload(payload, [VAULT_SECRET_DISCOVERY_INCOMPLETE]);

  assert.equal(Object.getPrototypeOf(safe), Object.prototype);
  assert.equal(Object.hasOwn(safe, '__proto__'), true);
  assert.equal(safe['__proto__'].secret, REDACTED);
  assert.equal(safe.nested.a.b.c, '[nested content omitted]');
  assert.equal(safe.wide.length, 50);
  assert.equal(safe.wide[0].label, REDACTED);
  assert.equal(({}).polluted, undefined);
});


test('structured token extraction fails closed when JSON is malformed, oversized or traversal-bounded', () => {
  const malformed = '{"accessToken":"opaque-token"';
  assert.ok(extractStructuredSecretValues(malformed).includes(VAULT_SECRET_DISCOVERY_INCOMPLETE));

  const oversized = JSON.stringify({ accessToken: 'oversized-token-' + 'x'.repeat(256_100) });
  assert.ok(extractStructuredSecretValues(oversized).includes(VAULT_SECRET_DISCOVERY_INCOMPLETE));

  const wideArray = Array.from({ length: 65 }, (_, index) => ({ label: `field-${index}` }));
  wideArray[64] = { accessToken: 'token-beyond-array-bound' };
  assert.ok(extractStructuredSecretValues(JSON.stringify(wideArray)).includes(VAULT_SECRET_DISCOVERY_INCOMPLETE));

  const wideObject = Object.fromEntries([
    ['accessToken', 'token-seen-before-bound'],
    ...Array.from({ length: 128 }, (_, index) => [`field${index}`, 'ordinary']),
    ['lateRefreshToken', 'token-beyond-object-bound'],
  ]);
  const wideValues = extractStructuredSecretValues(JSON.stringify(wideObject));
  assert.ok(wideValues.includes('token-seen-before-bound'));
  assert.ok(wideValues.includes(VAULT_SECRET_DISCOVERY_INCOMPLETE));

  let deep = { accessToken: 'token-beyond-depth-bound' };
  for (let depth = 0; depth < 9; depth += 1) deep = { nested: deep };
  assert.ok(extractStructuredSecretValues(JSON.stringify(deep)).includes(VAULT_SECRET_DISCOVERY_INCOMPLETE));
});

test('a truncated structured Vault token scan makes subsequent live payloads fail closed', () => {
  const truncatedTokenSet = JSON.stringify({
    ...Object.fromEntries(Array.from({ length: 129 }, (_, index) => [`field${index}`, 'ordinary'])),
    accessToken: 'opaque-token-outside-scan-bound',
  });
  const fakeVault = {
    listSecrets: () => ['token-set'],
    getSecret: () => truncatedTokenSet,
  };
  const knownSecrets = collectKnownVaultSecrets(fakeVault, ['oauth']);
  assert.ok(knownSecrets.includes(VAULT_SECRET_DISCOVERY_INCOMPLETE));

  assert.deepEqual(
    sanitizeToolEventPayload({ message: 'could contain the unscanned token' }, knownSecrets),
    { message: REDACTED },
  );
});

test('Vault namespace-list failures mark discovery incomplete and fail closed', () => {
  const fakeVault = {
    listSecrets(namespace) {
      if (namespace === 'unreadable-namespace') throw new Error('vault index unavailable');
      return ['access'];
    },
    getSecret(namespace, key) {
      return namespace === 'healthy' && key === 'access' ? 'opaque-known-secret' : null;
    },
  };

  const knownSecrets = collectKnownVaultSecrets(fakeVault, ['unreadable-namespace', 'healthy']);
  assert.ok(knownSecrets.includes(VAULT_SECRET_DISCOVERY_INCOMPLETE));
  assert.ok(knownSecrets.includes('opaque-known-secret'));

  const safe = sanitizeToolEventPayload({
    name: 'tool_call',
    args: { query: 'may contain an opaque credential', count: 3 },
  }, knownSecrets);
  assert.deepEqual(safe, {
    name: REDACTED,
    args: { query: REDACTED, count: 3 },
  });
});

test('Vault entry-read failures mark discovery incomplete and fail closed', () => {
  const fakeVault = {
    listSecrets(namespace) {
      return namespace === 'partial' ? ['readable', 'unreadable'] : [];
    },
    getSecret(namespace, key) {
      if (key === 'unreadable') throw new Error('Vault entry cannot be decrypted');
      return key === 'readable' ? 'opaque-known-secret' : null;
    },
  };

  const knownSecrets = collectKnownVaultSecrets(fakeVault, ['partial']);
  assert.ok(knownSecrets.includes(VAULT_SECRET_DISCOVERY_INCOMPLETE));
  assert.ok(knownSecrets.includes('opaque-known-secret'));

  const safe = sanitizeToolEventPayload({
    message: 'A credential could be embedded in this error string.',
    nested: ['first opaque value', 'second opaque value'],
    accepted: true,
  }, knownSecrets);
  assert.deepEqual(safe, {
    message: REDACTED,
    nested: [REDACTED, REDACTED],
    accepted: true,
  });
});

test('Vault discovery remains selective when every known namespace and entry is readable', () => {
  const fakeVault = {
    listSecrets(namespace) {
      return namespace === 'oauth' ? ['token-set'] : [];
    },
    getSecret(namespace, key) {
      return namespace === 'oauth' && key === 'token-set'
        ? JSON.stringify({ access_token: 'structured-access-token', refresh_token: 'structured-refresh-token' })
        : null;
    },
  };

  const knownSecrets = collectKnownVaultSecrets(fakeVault, ['oauth', 'provider']);
  assert.ok(!knownSecrets.includes(VAULT_SECRET_DISCOVERY_INCOMPLETE));
  assert.ok(knownSecrets.includes('structured-access-token'));
  assert.ok(knownSecrets.includes('structured-refresh-token'));
});
