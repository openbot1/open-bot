import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/settingsChildErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const { redactErrorMessage, redactDisplayValue, REDACTED_DISPLAY_VALUE } = await import(helperUrl);

const crash = readFileSync(new URL('../apps/desktop/src/renderer/components/CrashReportsSection.tsx', import.meta.url), 'utf8');
const notifications = readFileSync(new URL('../apps/desktop/src/renderer/components/NotificationsSection.tsx', import.meta.url), 'utf8');

test('all five crash-report and three notification exception displays use the canonical redactor', () => {
  for (const source of [crash, notifications]) {
    assert.ok(source.includes("import { redactErrorMessage } from './settingsChildErrorRedaction';"));
    assert.doesNotMatch(source, /setError\(e instanceof Error\s*\?\s*e\.message/);
    assert.doesNotMatch(source, /window\.openBot\.[^\n]*redactErrorMessage/);
  }
  assert.equal((crash.match(/setError\(redactErrorMessage\(e, t\('settings\.crashReports/g) ?? []).length, 5);
  assert.equal((notifications.match(/setError\(redactErrorMessage\(e, t\('settings\.notifications/g) ?? []).length, 3);
});

test('Settings child errors announce as atomic assertive alerts', () => {
  for (const [source, name] of [[crash, 'CrashReportsSection'], [notifications, 'NotificationsSection']]) {
    assert.match(source, /className="error" role="alert" aria-live="assertive" aria-atomic="true">\{error\}<\/p>/, name);
  }
});

test('crash-report and notification failures redact credential material, retaining ordinary diagnostics', () => {
  const cases = [
    ['Crash report load failed: api_key=INLINE_CRASH_KEY', 'Crash reports could not be loaded.'],
    ['Crash report read failed: Bearer INLINE_CRASH_TOKEN', 'Report could not be opened.'],
    ['Crash report delete failed: https://user:INLINE_CRASH_PASSWORD@example.test/report', 'Report could not be deleted.'],
    ['Notification permission failed: authorization: Basic INLINE_NOTIFY_BASIC_SECRET', 'Notification settings could not be saved.'],
    ['Notification daemon failed: session_id=INLINE_NOTIFY_SESSION', 'Test notification failed.'],
    ['Settings service failed: ghp_0123456789abcdefghijkl', 'Settings could not be loaded.'],
  ];
  for (const [message, fallback] of cases) {
    assert.equal(redactErrorMessage(new Error(message), fallback), REDACTED_DISPLAY_VALUE, message);
  }
  for (const message of [
    'Crash reporting is disabled.',
    'Notifications are not supported by this desktop environment.',
    'The report no longer exists.',
    'auth: required',
  ]) {
    assert.equal(redactErrorMessage(new Error(message), 'Operation failed.'), message);
  }
});

test('unknown failures fall back and the redactor does not mutate crash/notification data', () => {
  assert.equal(redactErrorMessage({ message: 'token=INLINE_UNKNOWN' }, 'Unable to continue.'), 'Unable to continue.');
  assert.equal(redactErrorMessage(null, 'Unable to continue.'), 'Unable to continue.');
  const record = { source: 'desktop', error: 'api_key=INLINE_REPORT_SOURCE_KEY' };
  const display = redactDisplayValue(record);
  assert.deepEqual(display, { source: 'desktop', error: REDACTED_DISPLAY_VALUE });
  assert.equal(record.error, 'api_key=INLINE_REPORT_SOURCE_KEY');
});
