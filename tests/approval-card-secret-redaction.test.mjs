import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  maskApprovalArgs,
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
  assert.ok(cardSource.includes("import { maskApprovalArgs, restoreRedactedApprovalArgs } from './approvalArgs'"));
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


test('named key, cookie and session assignments are redacted in ordinary text fields', () => {
  const original = {
    description: 'client_secret=CLIENT_SECRET_INLINE',
    query: 'https://example.test/?key=QUERY_KEY_VALUE',
    diagnostic: 'error="api_key=API_KEY_INLINE"; session=/sessionId=SESSION_INLINE',
    cookie: 'COOKIE_PROPERTY_VALUE',
    sessionId: 'SESSION_PROPERTY_VALUE',
    key: 'BARE_KEY_PROPERTY_VALUE',
    cloud: {
      aws_access_key_id: 'AWS_ACCESS_ID_VALUE',
      aws_secret_access_key: 'AWS_SECRET_VALUE',
      aws_session_token: 'AWS_SESSION_VALUE',
    },
    visible: 'The key is visible in this ordinary sentence.',
  };
  const redacted = maskApprovalArgs(original);
  const serialized = JSON.stringify(redacted);
  for (const secret of [
    'CLIENT_SECRET_INLINE', 'QUERY_KEY_VALUE', 'API_KEY_INLINE', 'SESSION_INLINE',
    'COOKIE_PROPERTY_VALUE', 'SESSION_PROPERTY_VALUE', 'BARE_KEY_PROPERTY_VALUE',
    'AWS_ACCESS_ID_VALUE', 'AWS_SECRET_VALUE', 'AWS_SESSION_VALUE',
  ]) {
    assert.ok(!serialized.includes(secret), 'credential leaked from approval editor: ' + secret);
  }
  assert.equal(redacted.visible, original.visible, 'ordinary prose remains readable');
  assert.deepEqual(restoreRedactedApprovalArgs(redacted, original), original);
});

test('replacing an inline named credential never silently restores the old secret', () => {
  const original = { diagnostic: 'client_secret=OLD_INLINE_SECRET' };
  const edited = { diagnostic: 'client_secret=NEW_INLINE_SECRET' };
  assert.deepEqual(restoreRedactedApprovalArgs(edited, original), edited);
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
