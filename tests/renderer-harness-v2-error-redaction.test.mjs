import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/harnessV2ErrorRedaction.ts', import.meta.url))],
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
  redactHarnessV2ErrorMessage,
} = await import(helperUrl);

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/HarnessV2View.tsx', import.meta.url),
  'utf8',
);

test('all six Harness v2 caught exceptions are sanitized before renderer error state', () => {
  assert.ok(source.includes("import { redactHarnessV2ErrorMessage } from './harnessV2ErrorRedaction';"));
  assert.equal((source.match(/redactHarnessV2ErrorMessage\(e, t\('harness2\./g) ?? []).length, 6);
  assert.ok(source.includes("redactHarnessV2ErrorMessage(latest.error, t('harness2.loadError')).slice(0, 200)"));
  assert.doesNotMatch(source, /setError\(e instanceof Error\s*\?\s*e\.message/);
  assert.match(source, /<div className="error-banner" role="alert" aria-live="assertive" aria-atomic="true">/);
});

test('Harness v2 failures redact credentials without hiding ordinary operational diagnostics', () => {
  const fallback = 'Harness operation failed.';
  const secrets = [
    'Routine create failed: api_key=INLINE_HARNESS_KEY',
    'Webhook delivery failed: Bearer INLINE_HARNESS_BEARER',
    'Routine retry failed: authorization: Basic INLINE_HARNESS_BASIC',
    'Harness health probe failed: session_id=INLINE_HARNESS_SESSION',
    'Webhook receiver failed: https://user:INLINE_HARNESS_PASSWORD@example.test/hook',
    'Provider error: ghp_0123456789abcdefghijkl',
  ];
  for (const message of secrets) {
    assert.equal(redactHarnessV2ErrorMessage(new Error(message), fallback), REDACTED_DISPLAY_VALUE, message);
    assert.equal(redactHarnessV2ErrorMessage(message, fallback), REDACTED_DISPLAY_VALUE, message);
  }
  for (const message of [
    'The routine is no longer available.',
    'No bots are configured for health checks.',
    'auth: required',
  ]) {
    assert.equal(redactHarnessV2ErrorMessage(new Error(message), fallback), message);
    assert.equal(redactHarnessV2ErrorMessage(message, fallback), message);
  }
});

test('unknown and empty failures use localized fallback; display sanitization never mutates source objects', () => {
  const fallback = 'Không thể tải Harness.';
  assert.equal(redactHarnessV2ErrorMessage({ message: 'token=INLINE_UNKNOWN' }, fallback), fallback);
  assert.equal(redactHarnessV2ErrorMessage(null, fallback), fallback);
  assert.equal(redactHarnessV2ErrorMessage(new Error(''), fallback), fallback);

  const original = { authorization: 'Bearer INLINE_SOURCE_HARNESS_TOKEN', label: 'local routine' };
  const display = redactDisplayValue(original);
  assert.deepEqual(display, { authorization: REDACTED_DISPLAY_VALUE, label: 'local routine' });
  assert.equal(original.authorization, 'Bearer INLINE_SOURCE_HARNESS_TOKEN');
  assert.ok(source.includes('window.openBot.createHarnessRoutine({'));
  assert.ok(source.includes('window.openBot.runHarnessRoutineNow(routine.id)'));
  assert.ok(source.includes('latest.error ?'));
});
