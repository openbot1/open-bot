import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  maskApprovalArgs,
  maskApprovalSummary,
  REDACTED_SECRET_VALUE,
  restoreRedactedApprovalArgs,
} from '../apps/desktop/src/renderer/components/approvalArgs.ts';

const cardSource = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ApprovalCard.tsx', import.meta.url),
  'utf8',
);

test('approval editor JSON masks nested credential-shaped values without mutating source args', () => {
  const original = {
    apiKey: 'TOP_LEVEL_API_KEY_VALUE',
    profile: { displayName: 'Visible name', password: 'NESTED_PASSWORD_VALUE' },
    headers: [{ Authorization: 'Bearer HEADER_SECRET_VALUE' }, { accept: 'application/json' }],
    private_key: 'PRIVATE_KEY_VALUE',
  };
  const redacted = maskApprovalArgs(original);
  const serialized = JSON.stringify(redacted);
  for (const secret of ['TOP_LEVEL_API_KEY_VALUE', 'NESTED_PASSWORD_VALUE', 'HEADER_SECRET_VALUE', 'PRIVATE_KEY_VALUE']) {
    assert.ok(!serialized.includes(secret), `secret leaked into editor JSON: ${secret}`);
  }
  assert.deepEqual(redacted, {
    apiKey: REDACTED_SECRET_VALUE,
    profile: { displayName: 'Visible name', password: REDACTED_SECRET_VALUE },
    headers: [{ Authorization: REDACTED_SECRET_VALUE }, { accept: 'application/json' }],
    private_key: REDACTED_SECRET_VALUE,
  });
  assert.equal(original.apiKey, 'TOP_LEVEL_API_KEY_VALUE');
  assert.equal(original.profile.password, 'NESTED_PASSWORD_VALUE');
});

test('approving edited JSON restores unchanged placeholders and retains visible edits', () => {
  const original = {
    apiKey: 'KEEP_API_KEY_SECRET',
    nested: { password: 'KEEP_PASSWORD_SECRET', label: 'before' },
    headers: [{ authorization: 'KEEP_AUTH_SECRET' }],
  };
  const edited = JSON.parse(JSON.stringify(maskApprovalArgs(original)));
  edited.nested.label = 'after';
  const restored = restoreRedactedApprovalArgs(edited, original);
  assert.deepEqual(restored, {
    apiKey: 'KEEP_API_KEY_SECRET',
    nested: { password: 'KEEP_PASSWORD_SECRET', label: 'after' },
    headers: [{ authorization: 'KEEP_AUTH_SECRET' }],
  });
});

test('explicit secret replacement and removal are respected', () => {
  const original = { apiToken: 'OLD_TOKEN', nested: { password: 'OLD_PASSWORD' } };
  const replaced = restoreRedactedApprovalArgs(
    { apiToken: 'NEW_TOKEN', nested: { password: 'NEW_PASSWORD' } },
    original,
  );
  assert.deepEqual(replaced, { apiToken: 'NEW_TOKEN', nested: { password: 'NEW_PASSWORD' } });
  const removed = restoreRedactedApprovalArgs({ nested: {} }, original);
  assert.deepEqual(removed, { nested: {} });
});

test('ApprovalCard only initializes the editor from redacted args and restores placeholders on submit', () => {
  assert.ok(cardSource.includes("import { maskApprovalArgs, maskApprovalSummary, restoreRedactedApprovalArgs } from './approvalArgs'"));
  assert.ok(cardSource.includes('const editorInitialArgs = JSON.stringify(maskApprovalArgs(callArgs), null, 2)'));
  assert.ok(cardSource.includes('useState(editorInitialArgs)'));
  assert.ok(cardSource.includes('argsText !== editorInitialArgs'));
  assert.ok(cardSource.includes('restoreRedactedApprovalArgs(parsed, callArgs)'));
});

test('JSON special keys remain own data properties and never alter object prototypes', () => {
  const original = JSON.parse('{"__proto__":{"password":"PROTO_SECRET"},"constructor":{"apiKey":"CTOR_SECRET"}}');
  const redacted = maskApprovalArgs(original);
  assert.equal(Object.getPrototypeOf(redacted), Object.prototype);
  assert.equal(Object.getPrototypeOf(redacted.__proto__), Object.prototype);
  assert.equal(redacted.__proto__.password, REDACTED_SECRET_VALUE);
  assert.equal(redacted.constructor.apiKey, REDACTED_SECRET_VALUE);
  assert.ok(!JSON.stringify(redacted).includes('PROTO_SECRET'));
  assert.ok(!JSON.stringify(redacted).includes('CTOR_SECRET'));

  const restored = restoreRedactedApprovalArgs(redacted, original);
  assert.equal(Object.getPrototypeOf(restored), Object.prototype);
  assert.equal(Object.getPrototypeOf(restored.__proto__), Object.prototype);
  assert.equal(restored.__proto__.password, 'PROTO_SECRET');
  assert.equal(restored.constructor.apiKey, 'CTOR_SECRET');
  assert.equal(Object.prototype.hasOwnProperty.call(restored, '__proto__'), true);
});

test('free-form bearer, sk- and xai-shaped secrets are masked even under ordinary field names', () => {
  const original = {
    message: 'Authorization: Bearer HEADER_VALUE_ABC',
    prompt: 'Use sk-ABCD1234_secret for this request',
    opaqueValues: ['xai-ABCD1234_secret'],
    visible: 'ordinary public text',
  };
  const redacted = maskApprovalArgs(original);
  const serialized = JSON.stringify(redacted);
  for (const secret of ['HEADER_VALUE_ABC', 'sk-ABCD1234_secret', 'xai-ABCD1234_secret']) {
    assert.ok(!serialized.includes(secret), `secret-shaped value leaked: ${secret}`);
  }
  assert.deepEqual(redacted, {
    message: REDACTED_SECRET_VALUE,
    prompt: REDACTED_SECRET_VALUE,
    opaqueValues: [REDACTED_SECRET_VALUE],
    visible: 'ordinary public text',
  });
  assert.deepEqual(restoreRedactedApprovalArgs(redacted, original), original);
});

test('editing a shape-redacted free-form field never silently restores a changed field', () => {
  const original = { text: 'Bearer ORIGINAL_SECRET_VALUE' };
  const edited = { text: 'user replaced this text' };
  assert.deepEqual(restoreRedactedApprovalArgs(edited, original), edited);
});


test('free-form credential assignments in ordinary fields are hidden and restored only when unchanged', () => {
  const original = {
    command: 'curl https://example.test --header "api_key=INLINE_API_SECRET"',
    prompt: "connect with password: 'TWO WORD PASSWORD'",
    note: 'Authorization: Bearer INLINE_BEARER_SECRET',
    pem: '-----BEGIN PRIVATE KEY-----\nPRIVATE_MATERIAL\n-----END PRIVATE KEY-----',
    visible: 'ordinary public text',
  };
  const redacted = maskApprovalArgs(original);
  const serialized = JSON.stringify(redacted);
  for (const secret of ['INLINE_API_SECRET', 'TWO WORD PASSWORD', 'INLINE_BEARER_SECRET', 'PRIVATE_MATERIAL']) {
    assert.ok(!serialized.includes(secret), 'credential leaked from an ordinary field: ' + secret);
  }
  assert.deepEqual(redacted, {
    command: REDACTED_SECRET_VALUE,
    prompt: REDACTED_SECRET_VALUE,
    note: REDACTED_SECRET_VALUE,
    pem: REDACTED_SECRET_VALUE,
    visible: 'ordinary public text',
  });
  assert.deepEqual(restoreRedactedApprovalArgs(redacted, original), original);
});

test('approval summaries from core are sanitized again, including truncated JSON text', () => {
  const coordinatorSummary = JSON.stringify({
    command: 'curl --header "api_key=SUMMARY_API_SECRET"',
    detail: 'ordinary',
  });
  const safe = maskApprovalSummary(coordinatorSummary);
  assert.ok(!safe.includes('SUMMARY_API_SECRET'));
  assert.ok(safe.includes(REDACTED_SECRET_VALUE));
  assert.ok(!maskApprovalSummary('{"command":"password=TRUNCATED_SECRET').includes('TRUNCATED_SECRET'));
  assert.equal(maskApprovalSummary('{"path":"notes/todo.md"}'), '{"path":"notes/todo.md"}');
});

test('explicit free-form credential replacement is not restored from the original value', () => {
  const original = { command: 'curl --header api_key=OLD_INLINE_SECRET' };
  const edited = { command: 'curl --header api_key=NEW_INLINE_SECRET' };
  assert.deepEqual(restoreRedactedApprovalArgs(edited, original), edited);
});


test('common provider credential fingerprints are redacted inside ordinary fields', () => {
  const secrets = {
    githubClassic: 'ghp_' + '123456789012345678901234567890123456',
    githubFineGrained: 'github_pat_' + '11AA22BB33CC44DD55EE66FF77GG88HH99II00JJ11',
    gitlab: 'glpat-' + '123456789012345678901234',
    slack: 'xoxb-' + '123456789012-123456789012-abcdefghijklmnop',
    stripe: 'sk_' + 'live_' + '1234567890abcdefghijklmn',
    google: 'AIza' + 'SyD-12345678901234567890123456789012',
    npm: 'npm_' + '123456789012345678901234567890',
    sendgrid: 'SG.' + 'A'.repeat(20) + '.' + 'B'.repeat(20),
    awsAccessKeyId: 'AKIA' + 'ABCDEFGHIJKLMNOP',
    awsSessionKeyId: 'ASIA' + 'QRSTUVWXYZABCDEF',
    huggingFace: 'hf_' + 'H'.repeat(32),
    pypi: 'pypi-' + 'P'.repeat(48),
    dockerPat: 'dckr_pat_' + 'D'.repeat(40),
  };
  const original = {
    ...secrets,
    command: 'AWS_SECRET_ACCESS_KEY=' + 'AWS_SECRET_MATERIAL_123456',
    visible: 'ordinary public text',
  };
  const redacted = maskApprovalArgs(original);
  for (const [name, secret] of Object.entries(secrets)) {
    assert.equal(redacted[name], REDACTED_SECRET_VALUE, name + ' must be redacted');
    assert.ok(!JSON.stringify(redacted).includes(secret), name + ' credential leaked');
  }
  assert.equal(redacted.command, REDACTED_SECRET_VALUE, 'AWS secret assignment in free text is redacted');
  assert.equal(redacted.visible, 'ordinary public text');
  assert.deepEqual(restoreRedactedApprovalArgs(redacted, original), original);
});

test('truncated approval summaries also hide recognized provider credentials', () => {
  const token = 'gh' + 'p_' + '123456789012345678901234567890123456';
  const truncated = '{"command":"' + token;
  const safe = maskApprovalSummary(truncated);
  assert.equal(safe, REDACTED_SECRET_VALUE);
  assert.ok(!safe.includes(token));
});

test('partial PEM private-key material is redacted even when a truncated summary has no END marker', () => {
  const partialPem = '-----BEGIN PRIVATE KEY-----\\nPARTIAL_PRIVATE_KEY_MATERIAL';
  assert.equal(maskApprovalArgs({ command: partialPem }).command, REDACTED_SECRET_VALUE);
  const truncatedSummary = '{"command":"' + partialPem;
  assert.equal(maskApprovalSummary(truncatedSummary), REDACTED_SECRET_VALUE);
  assert.ok(!maskApprovalSummary(truncatedSummary).includes('PARTIAL_PRIVATE_KEY_MATERIAL'));
});

test('URL user-info credentials are redacted in raw args and valid or truncated summaries', () => {
  const credentialUrl = 'https://registry-user:URL_PASSWORD_SECRET_123@registry.example.test/v2/';
  assert.equal(maskApprovalArgs({ command: credentialUrl }).command, REDACTED_SECRET_VALUE);
  const validSummary = JSON.stringify({ command: credentialUrl });
  assert.equal(maskApprovalSummary(validSummary), JSON.stringify({ command: REDACTED_SECRET_VALUE }));
  const truncatedSummary = '{"command":"' + credentialUrl;
  assert.equal(maskApprovalSummary(truncatedSummary), REDACTED_SECRET_VALUE);
  assert.ok(!maskApprovalSummary(truncatedSummary).includes('URL_PASSWORD_SECRET_123'));
});


test('session, cookie, bare-key and query credential forms are redacted at the renderer boundary', () => {
  const original = {
    session: 'SESSION_FIELD_SECRET_123',
    sessionId: 'SESSION_ID_FIELD_SECRET_123',
    cookie: 'COOKIE_FIELD_SECRET_123',
    key: 'BARE_KEY_FIELD_SECRET_123',
    clientSecret: 'CLIENT_SECRET_FIELD_123',
    command: 'curl https://example.test/path?key =QUERY_KEY_SECRET_123',
    message: 'cookie=INLINE_COOKIE_SECRET_123; sessionId=INLINE_SESSION_SECRET_123',
    event: 'auth-token:COLON_AUTH_SECRET_123 aws_session_token:COLON_AWS_SESSION_SECRET_123 access_key_id:COLON_ACCESS_ID_SECRET_123 signing_key=INLINE_SIGNING_KEY_SECRET_123',
    error: 'error="api_key=ERROR_API_SECRET_123" and secretKey=INLINE_SECRET_KEY_123',
    visible: 'The session overview is ready; the cookie banner is closed.',
  };
  const redacted = maskApprovalArgs(original);
  const serialized = JSON.stringify(redacted);
  for (const secret of [
    'SESSION_FIELD_SECRET_123',
    'SESSION_ID_FIELD_SECRET_123',
    'COOKIE_FIELD_SECRET_123',
    'BARE_KEY_FIELD_SECRET_123',
    'CLIENT_SECRET_FIELD_123',
    'QUERY_KEY_SECRET_123',
    'INLINE_COOKIE_SECRET_123',
    'INLINE_SESSION_SECRET_123',
    'COLON_AUTH_SECRET_123',
    'COLON_AWS_SESSION_SECRET_123',
    'COLON_ACCESS_ID_SECRET_123',
    'INLINE_SIGNING_KEY_SECRET_123',
    'ERROR_API_SECRET_123',
    'INLINE_SECRET_KEY_123',
  ]) {
    assert.ok(!serialized.includes(secret), 'credential leaked: ' + secret);
  }
  assert.equal(redacted.session, REDACTED_SECRET_VALUE);
  assert.equal(redacted.sessionId, REDACTED_SECRET_VALUE);
  assert.equal(redacted.cookie, REDACTED_SECRET_VALUE);
  assert.equal(redacted.key, REDACTED_SECRET_VALUE);
  assert.equal(redacted.clientSecret, REDACTED_SECRET_VALUE);
  assert.equal(redacted.command, REDACTED_SECRET_VALUE);
  assert.equal(redacted.message, REDACTED_SECRET_VALUE);
  assert.equal(redacted.event, REDACTED_SECRET_VALUE);
  assert.equal(redacted.error, REDACTED_SECRET_VALUE);
  assert.equal(redacted.visible, original.visible, 'ordinary prose remains readable');
  assert.deepEqual(restoreRedactedApprovalArgs(redacted, original), original);
});

test('truncated approval summary fails closed on session and bare-key assignments', () => {
  assert.equal(maskApprovalSummary('{"command":"curl ?key=TRUNCATED_KEY_SECRET_123'), REDACTED_SECRET_VALUE);
  assert.equal(maskApprovalSummary('{"message":"sessionId:TRUNCATED_SESSION_SECRET_123'), REDACTED_SECRET_VALUE);
});


test('author metadata and token counts stay visible while auth credential fields are redacted', () => {
  const original = {
    author: 'Ada Lovelace',
    authorName: 'Ada',
    oauthProvider: 'local',
    inputTokens: 128,
    outputTokens: 64,
    maxTokens: 2048,
    tokenCount: 192,
    authorization: 'Bearer AUTHORIZATION_SECRET',
    authToken: 'AUTH_TOKEN_SECRET',
    auth_header: 'BASIC_AUTH_SECRET',
  };
  const redacted = maskApprovalArgs(original);
  assert.deepEqual(redacted, {
    author: 'Ada Lovelace',
    authorName: 'Ada',
    oauthProvider: 'local',
    inputTokens: 128,
    outputTokens: 64,
    maxTokens: 2048,
    tokenCount: 192,
    authorization: REDACTED_SECRET_VALUE,
    authToken: REDACTED_SECRET_VALUE,
    auth_header: REDACTED_SECRET_VALUE,
  });
  assert.deepEqual(restoreRedactedApprovalArgs(redacted, original), original);
  assert.equal(original.authorization, 'Bearer AUTHORIZATION_SECRET', 'display masking never mutates source data');
});
