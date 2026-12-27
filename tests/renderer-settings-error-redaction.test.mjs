import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/SettingsView.tsx', import.meta.url),
  'utf8',
);
const helperSource = readFileSync(
  new URL('../apps/desktop/src/renderer/components/displayValueRedaction.ts', import.meta.url),
  'utf8',
);

const compiledHelper = ts.transpileModule(helperSource, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiledHelper).toString('base64')}`;
const { redactDisplayValue, REDACTED_DISPLAY_VALUE } = await import(helperUrl);

test('SettingsView routes every caught exception through display-only credential redaction', () => {
  assert.ok(source.includes("import { redactDisplayValue } from './displayValueRedaction';"));
  assert.match(source, /function safeErrorMessage\(value: unknown, fallback: string\): string/);
  assert.match(source, /const safeMessage = redactDisplayValue\(message\)/);
  const guarded = source.match(/safeErrorMessage\(e, t\('settings\.[^']+'\)\)/g) ?? [];
  assert.equal(guarded.length, 25, 'all 25 SettingsView exception display paths are guarded');
  assert.doesNotMatch(source, /e instanceof Error \? e\.message : t\('settings\./);
});

test('returned OAuth, update, API, plugin, model and perf errors are sanitized before display', () => {
  assert.equal((source.match(/safeErrorMessage\(res\?\.error, t\('settings\.oauthFailed'\)\)/g) ?? []).length, 2);
  assert.ok(source.includes("error: res.error ? safeErrorMessage(res.error, t('settings.updateFailed')) : undefined"));
  assert.ok(source.includes("error: legacy.error ? safeErrorMessage(legacy.error, t('settings.updateFailed')) : undefined"));
  assert.ok(source.includes("safeErrorMessage(res.lastError, t('settings.apiStartFailed'))"));
  assert.ok(source.includes("setOnePasswordStatus(redactDisplayValue(res) as OnePasswordBrokerStatusView)"));
  assert.ok(source.includes("setHookLog(redactDisplayValue(list) as HookLogView[])"));
  assert.ok(source.includes("redactDisplayValue(result) as HookTestRunView"));
  assert.ok(source.includes("safeErrorMessage(res.runningError, t('settings.pluginsToggleError'))"));
  assert.ok(source.includes("setPluginErrors(res.errors.map((item) => ({ ...item, error: safeErrorMessage(item.error, '') })))"));
  assert.ok(source.includes("safeErrorMessage(res.error, t('perf.clearError'))"));
  assert.equal((source.match(/safeErrorMessage\(res\.error, t\('settings\.testFailed'\)\)/g) ?? []).length, 2);
  assert.doesNotMatch(source, /res\?\.error \?\? t\('settings\.oauthFailed'\)/);
  assert.doesNotMatch(source, /res\.error \?\? t\('settings\.testFailed'\)/);
});

test('credential-like messages are redacted while ordinary settings feedback remains readable', () => {
  const messages = [
    'OAuth failed: Bearer INLINE_OAUTH_SECRET',
    'Provider returned api_key=INLINE_PROVIDER_KEY',
    'https://user:INLINE_PASSWORD@identity.example/callback',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'X-API-Key: INLINE_HEADER_KEY',
    'X-Auth-Token: INLINE_HEADER_TOKEN',
    'X-OpenAI-API-Key: INLINE_VENDOR_KEY',
    'X-GitHub-Token: INLINE_GITHUB_TOKEN',
    'Proxy-Authorization: Basic INLINE_PROXY_SECRET',
    'Set-Cookie: session=INLINE_COOKIE; Path=/',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.SIGNATURE_VALUE_123456789',
    'session_id=INLINE_SESSION_IDENTIFIER',
    'https://service.example/callback?key=INLINE_QUERY_KEY',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactDisplayValue(message), REDACTED_DISPLAY_VALUE, message);
  }
  const ordinary = 'The settings could not be saved. Please try again.';
  assert.equal(redactDisplayValue(ordinary), ordinary);
});

test('display redaction preserves author metadata but redacts explicit auth credentials', () => {
  const value = {
    author: 'local profile author',
    authorName: 'Open Bot User',
    authorization: 'Bearer INLINE_AUTHORIZATION',
    authToken: 'INLINE_AUTH_TOKEN',
    auth_header: 'INLINE_AUTH_HEADER',
    token: 'INLINE_GENERIC_TOKEN',
  };
  assert.deepEqual(redactDisplayValue(value), {
    author: 'local profile author',
    authorName: 'Open Bot User',
    authorization: REDACTED_DISPLAY_VALUE,
    authToken: REDACTED_DISPLAY_VALUE,
    auth_header: REDACTED_DISPLAY_VALUE,
    token: REDACTED_DISPLAY_VALUE,
  });
});
