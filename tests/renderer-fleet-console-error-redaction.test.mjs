import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/fleetConsoleErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const { REDACTED_DISPLAY_VALUE, redactDisplayValue, redactFleetConsoleErrorMessage } = await import(helperUrl);
const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetConsoleView.tsx', import.meta.url),
  'utf8',
);

test('Fleet Console sanitizes its load failure and all five directory/quota action exceptions', () => {
  assert.ok(source.includes("import { redactFleetConsoleErrorMessage } from './fleetConsoleErrorRedaction';"));
  assert.equal((source.match(/setError\(redactFleetConsoleErrorMessage\(err, t\('fleetConsole\.loadError'\)\)\);/g) ?? []).length, 1);
  assert.equal((source.match(/setActionError\(redactFleetConsoleErrorMessage\(err, t\('fleetConsole\./g) ?? []).length, 5);
  assert.doesNotMatch(source, /\(err as Error\)\.message/);
  assert.doesNotMatch(source, /window\.openBot\.[^\n]*redactFleetConsoleErrorMessage/);
});

test('Fleet Console load and action error regions are atomic assertive alerts', () => {
  const alerts = source.match(/role="alert" aria-live="assertive" aria-atomic="true"/g) ?? [];
  assert.equal(alerts.length, 2);
  assert.match(source, /\{error\}<\/p>/);
  assert.match(source, /\{actionError\}<\/p>/);
});

test('Fleet Console errors redact API tokens and credentials while keeping useful diagnostics', () => {
  const fallback = 'Fleet operation failed.';
  const fixtures = [
    'Fleet overview failed: api_key=INLINE_FLEET_API_KEY',
    'User directory update failed: Bearer INLINE_FLEET_BEARER',
    'Quota service failed: authorization: Basic INLINE_FLEET_BASIC',
    'Fleet API failed: https://fleet-user:INLINE_FLEET_PASSWORD@example.test/api',
    'Fleet identity failed: session_id=INLINE_FLEET_SESSION',
    'Fleet provider failed: ghp_0123456789abcdefghijkl',
  ];
  for (const message of fixtures) {
    assert.equal(redactFleetConsoleErrorMessage(new Error(message), fallback), REDACTED_DISPLAY_VALUE, message);
    assert.equal(redactFleetConsoleErrorMessage(message, fallback), REDACTED_DISPLAY_VALUE, message);
  }
  for (const message of [
    'The fleet has no registered bots.',
    'The user directory is empty.',
    'The quota is above the configured limit.',
    'auth: required',
  ]) {
    assert.equal(redactFleetConsoleErrorMessage(new Error(message), fallback), message);
    assert.equal(redactFleetConsoleErrorMessage(message, fallback), message);
  }
});

test('unknown errors use localized fallback and source payloads are not mutated', () => {
  const fallback = 'Không thể tải bảng điều khiển fleet.';
  assert.equal(redactFleetConsoleErrorMessage({ message: 'token=INLINE_UNKNOWN' }, fallback), fallback);
  assert.equal(redactFleetConsoleErrorMessage(null, fallback), fallback);
  const original = { userId: 'local-user', authToken: 'INLINE_SOURCE_FLEET_TOKEN' };
  const display = redactDisplayValue(original);
  assert.deepEqual(display, { userId: 'local-user', authToken: REDACTED_DISPLAY_VALUE });
  assert.equal(original.authToken, 'INLINE_SOURCE_FLEET_TOKEN');
  assert.ok(source.includes('callOpenBot<FleetConsoleUserView>'));
  assert.ok(source.includes('callOpenBot<BotQuotaView>'));
});
