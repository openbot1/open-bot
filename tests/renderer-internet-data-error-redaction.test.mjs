import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/internetDataErrorRedaction.ts', import.meta.url))],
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
  redactInternetErrorMessage,
  redactInternetStatusMessage,
} = await import(helperUrl);
const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/InternetDataView.tsx', import.meta.url),
  'utf8',
);

test('all seven InternetDataView exception sinks use canonical display-only redaction', () => {
  assert.ok(source.includes("import { redactInternetErrorMessage, redactInternetStatusMessage } from './internetDataErrorRedaction';"));
  assert.equal(
    (source.match(/setError\(redactInternetErrorMessage\(e, t\('internet\.loadError'\)\)\);/g) ?? []).length,
    7,
  );
  assert.doesNotMatch(source, /setError\(e instanceof Error\s*\?\s*e\.message/);
  assert.ok(source.includes('redactInternetStatusMessage(watch.lastError)'));
  assert.doesNotMatch(source, /window\.openBot\.[^\n]*redactInternet(Error|Status)Message/);
});

test('global Internet Data errors and persisted watch diagnostics have distinct stable live-region semantics', () => {
  assert.match(source, /<p className="error" role="alert" aria-live="assertive" aria-atomic="true">\{error\}<\/p>/);
  assert.match(source, /<div className="error" role="status" aria-live="polite" aria-atomic="true">\{redactInternetStatusMessage\(watch\.lastError\)\}<\/div>/);
});

test('Internet Data failures mask credential material while ordinary operational errors remain useful', () => {
  const fallback = 'Internet Data operation failed.';
  const fixtures = [
    'Feed subscription failed: api_key=INLINE_FEED_KEY',
    'Watch check failed: Bearer INLINE_WATCH_TOKEN',
    'Internet source failed: https://user:INLINE_FEED_PASSWORD@example.test/rss',
    'Feed request failed: authorization: Basic INLINE_FEED_BASIC_SECRET',
    'Watch provider failed: session_id=INLINE_WATCH_SESSION',
    'Feed request failed: ghp_0123456789abcdefghijkl',
  ];
  for (const message of fixtures) {
    assert.equal(redactInternetErrorMessage(new Error(message), fallback), REDACTED_DISPLAY_VALUE, message);
  }
  for (const message of [
    'The feed is unavailable.',
    'The watch has not been checked yet.',
    'No new entries were found.',
    'auth: required',
  ]) {
    assert.equal(redactInternetErrorMessage(new Error(message), fallback), message);
    assert.equal(redactInternetStatusMessage(message), message);
  }
});

test('unknown exceptions use the localized fallback and watch redaction is non-mutating', () => {
  const fallback = 'Unable to load Internet Data.';
  assert.equal(redactInternetErrorMessage({ message: 'token=INLINE_UNKNOWN' }, fallback), fallback);
  assert.equal(redactInternetErrorMessage('Bearer INLINE_THROWN_STRING', fallback), fallback);
  assert.equal(redactInternetErrorMessage(null, fallback), fallback);
  assert.equal(redactInternetErrorMessage(new Error(''), fallback), fallback);

  const watch = { url: 'https://example.test/feed', lastError: 'api_key=INLINE_PERSISTED_WATCH_KEY' };
  assert.equal(redactInternetStatusMessage(watch.lastError), REDACTED_DISPLAY_VALUE);
  assert.equal(watch.lastError, 'api_key=INLINE_PERSISTED_WATCH_KEY');
  const display = redactDisplayValue(watch);
  assert.deepEqual(display, { url: 'https://example.test/feed', lastError: REDACTED_DISPLAY_VALUE });
  assert.equal(watch.lastError, 'api_key=INLINE_PERSISTED_WATCH_KEY');
});
