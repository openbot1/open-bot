import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/automationErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const { REDACTED_DISPLAY_VALUE, redactDisplayValue, redactAutomationErrorMessage } = await import(helperUrl);
const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AutomationsView.tsx', import.meta.url),
  'utf8',
);

test('all 22 AutomationsView caught-exception displays use canonical display-only redaction', () => {
  assert.ok(source.includes("import { redactAutomationErrorMessage } from './automationErrorRedaction';"));
  assert.equal(
    (source.match(/setError\(redactAutomationErrorMessage\(e, t\('automations\./g) ?? []).length,
    22,
  );
  assert.doesNotMatch(source, /setError\(e instanceof Error\s*\?\s*e\.message/);
  assert.doesNotMatch(source, /window\.openBot\.[^\n]*redactAutomationErrorMessage/);
});

test('AutomationsView error feedback remains an atomic assertive alert', () => {
  assert.match(source, /className="error"[^>]*role="alert"[^>]*aria-live="assertive"[^>]*aria-atomic="true"/);
});

test('webhook, Slack and Composio failures redact credentials but preserve normal provider diagnostics', () => {
  const fallback = 'Automation operation failed.';
  const fixtures = [
    'Webhook request failed: api_key=INLINE_WEBHOOK_KEY',
    'Webhook signing failed: Bearer INLINE_WEBHOOK_BEARER',
    'Slack secret rejected: xoxb-1234567890-abcdefghi',
    'Slack API failed: https://user:INLINE_SLACK_PASSWORD@example.test/hook',
    'Composio authentication failed: authorization: Basic INLINE_COMPOSIO_BASIC_SECRET',
    'Composio token refresh failed: session_id=INLINE_COMPOSIO_SESSION',
    'Automation provider failed: ghp_0123456789abcdefghijkl',
    'Webhook request failed: client_secret=INLINE_CLIENT_SECRET',
  ];
  for (const message of fixtures) {
    assert.equal(redactAutomationErrorMessage(new Error(message), fallback), REDACTED_DISPLAY_VALUE, message);
  }
  for (const message of [
    'The webhook endpoint is unavailable.',
    'Slack did not accept the test event.',
    'Composio could not list connected apps.',
    'auth: required',
    'Basic authentication failed',
  ]) {
    assert.equal(redactAutomationErrorMessage(new Error(message), fallback), message);
  }
});

test('unknown and empty exceptions use localized fallback; redaction never mutates secret-bearing objects', () => {
  const fallback = 'Unable to complete this automation action.';
  assert.equal(redactAutomationErrorMessage({ message: 'token=INLINE_UNKNOWN' }, fallback), fallback);
  assert.equal(redactAutomationErrorMessage('Bearer INLINE_THROWN_STRING', fallback), fallback);
  assert.equal(redactAutomationErrorMessage(null, fallback), fallback);
  assert.equal(redactAutomationErrorMessage(new Error(''), fallback), fallback);

  const original = { provider: 'Slack', secret: 'INLINE_SOURCE_AUTOMATION_SECRET' };
  const display = redactDisplayValue(original);
  assert.deepEqual(display, { provider: 'Slack', secret: REDACTED_DISPLAY_VALUE });
  assert.equal(original.secret, 'INLINE_SOURCE_AUTOMATION_SECRET');
});
