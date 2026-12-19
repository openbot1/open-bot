import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ProfileSection.tsx', import.meta.url),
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

test('ProfileSection load and save failures are announced as atomic alerts', () => {
  assert.match(
    source,
    /\{error && <p className="error" role="alert" aria-atomic="true" data-testid="profile-error">\{error\}<\/p>\}/,
  );
  assert.match(source, /setError\(String\(redactDisplayValue\(e instanceof Error \? e\.message : t\('profile\.loadError'\)\)\)\)/);
  assert.match(source, /setError\(String\(redactDisplayValue\(e instanceof Error \? e\.message : t\('profile\.saveError'\)\)\)\)/);
});

test('ProfileSection successful profile saves are announced as polite atomic status', () => {
  assert.match(
    source,
    /\{saved && <p className="hint" role="status" aria-live="polite" aria-atomic="true" data-testid="profile-saved">\{t\('profile\.saved'\)\}<\/p>\}/,
  );
});

test('ProfileSection keeps the local profile IPC and save lifecycle unchanged', () => {
  assert.match(source, /\.getUserProfile\(\)/);
  assert.match(source, /window\.openBot\.updateUserProfile\(\{/);
  assert.match(source, /setSaving\(true\)/);
  assert.match(source, /disabled=\{saving\}/);
  assert.match(source, /setSaved\(true\)/);
});

test('ProfileSection sanitizes credential-bearing load/save exceptions before display', () => {
  assert.ok(source.includes("import { redactDisplayValue } from './displayValueRedaction';"));
  assert.equal(
    (source.match(/setError\(String\(redactDisplayValue\(e instanceof Error/g) ?? []).length,
    2,
    'both asynchronous profile error paths use display-only redaction',
  );
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
  const messages = [
    'Profile load failed: Bearer INLINE_PROFILE_TOKEN',
    'Profile save rejected api_key=INLINE_PROFILE_KEY',
    'https://user:INLINE_PROFILE_PASSWORD@profile.example/update',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'X-API-Key: INLINE_HEADER_KEY',
    'X-Auth-Token: INLINE_HEADER_TOKEN',
    'X-OpenAI-API-Key: INLINE_VENDOR_KEY',
    'X-GitHub-Token: INLINE_GITHUB_TOKEN',
    'Proxy-Authorization: Basic INLINE_PROXY_SECRET',
    'Set-Cookie: session=INLINE_COOKIE; Path=/',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_PROFILE_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactDisplayValue(message), REDACTED_DISPLAY_VALUE, message);
  }
  const ordinary = 'The profile could not be saved. Please try again.';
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
