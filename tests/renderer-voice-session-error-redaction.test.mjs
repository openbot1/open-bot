import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/voiceSessionErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const {
  REDACTED_DISPLAY_VALUE,
  redactDisplayValue,
  redactVoiceSessionErrorMessage,
} = await import(helperUrl);

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VoiceSessionPanel.tsx', import.meta.url),
  'utf8',
);

test('all Voice Session caught exceptions and host error results are sanitized at display time', () => {
  assert.ok(source.includes("import { redactVoiceSessionErrorMessage } from './voiceSessionErrorRedaction';"));
  assert.equal((source.match(/redactVoiceSessionErrorMessage\\(e, t\\('voice\\.v7\\./g) ?? []).length, 8);
  assert.equal((source.match(/redactVoiceSessionErrorMessage\\(res\\.error, t\\('voice\\.v7\\./g) ?? []).length, 7);
  assert.doesNotMatch(source, /setError\\(e instanceof Error\\s*\\?\\s*e\\.message/);
  assert.doesNotMatch(source, /setError\\(res\\.error\\s*\\?\\?/);
  assert.match(source, /<p className="error" role="alert" aria-live="assertive" aria-atomic="true">\\{error\\}<\\/p>/);
});

test('Voice Session failures hide bearer tokens, API keys, provider secrets and credential URLs', () => {
  const fallback = 'Voice session operation failed.';
  const secrets = [
    'Voice connect failed: Bearer INLINE_VOICE_BEARER',
    'Provider rejected api_key=INLINE_VOICE_API_KEY',
    'Voice session failed: session_id=INLINE_VOICE_SESSION_SECRET',
    'Provider response: authorization: Basic INLINE_VOICE_BASIC',
    'Voice endpoint failed: https://voice-user:INLINE_VOICE_PASSWORD@example.test/session',
    'Provider token: ghp_0123456789abcdefghijkl',
  ];
  for (const message of secrets) {
    assert.equal(redactVoiceSessionErrorMessage(new Error(message), fallback), REDACTED_DISPLAY_VALUE, message);
    assert.equal(redactVoiceSessionErrorMessage(message, fallback), REDACTED_DISPLAY_VALUE, message);
  }
});

test('ordinary diagnostics remain readable and unknown or empty failures use localized fallback', () => {
  const fallback = 'Không thể hoàn tất phiên thoại.';
  for (const message of [
    'The selected voice provider is unavailable.',
    'The session is already stopped.',
    'auth: required',
    'No transcript is available yet.',
  ]) {
    assert.equal(redactVoiceSessionErrorMessage(new Error(message), fallback), message);
    assert.equal(redactVoiceSessionErrorMessage(message, fallback), message);
  }
  assert.equal(redactVoiceSessionErrorMessage({ message: 'token=INLINE_UNKNOWN' }, fallback), fallback);
  assert.equal(redactVoiceSessionErrorMessage(null, fallback), fallback);
  assert.equal(redactVoiceSessionErrorMessage(new Error(''), fallback), fallback);
  assert.equal(redactVoiceSessionErrorMessage('   ', fallback), '   ');
});

test('display redaction is non-mutating and does not rewrite Voice Session source payload objects', () => {
  const original = {
    provider: 'openai-compatible',
    authorization: 'Bearer INLINE_SOURCE_VOICE_TOKEN',
    options: { sessionId: 'local-session' },
  };
  const display = redactDisplayValue(original);
  assert.deepEqual(display, {
    provider: 'openai-compatible',
    authorization: REDACTED_DISPLAY_VALUE,
    options: { sessionId: REDACTED_DISPLAY_VALUE },
  });
  assert.equal(original.authorization, 'Bearer INLINE_SOURCE_VOICE_TOKEN');
  assert.equal(original.options.sessionId, 'local-session');
  assert.ok(source.includes('api.voiceV7Create({'));
  assert.ok(source.includes('api.voiceV7Simulate({'));
  assert.ok(!/api\\.voiceV7\\w+\\(redactVoiceSessionErrorMessage/.test(source));
});
