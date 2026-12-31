import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/fleetOperationsErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const { REDACTED_DISPLAY_VALUE, redactDisplayValue, redactFleetOperationsError } = await import(helperUrl);
const read = (name) => readFileSync(new URL('../apps/desktop/src/renderer/components/' + name, import.meta.url), 'utf8');
const fleet = read('FleetView.tsx');
const fleet6 = read('FleetV6View.tsx');
const fleet8 = read('FleetV8View.tsx');
const overview = read('FleetOverviewTab.tsx');
const schedule = read('FleetScheduleTab.tsx');

test('all 14 Fleet dashboard exception sinks use canonical display-only redaction', () => {
  for (const [name, source] of [['FleetView', fleet], ['FleetV6View', fleet6], ['FleetV8View', fleet8], ['FleetOverviewTab', overview], ['FleetScheduleTab', schedule]]) {
    assert.ok(source.includes("import { redactFleetOperationsError } from './fleetOperationsErrorRedaction';"), name);
    assert.doesNotMatch(source, /\(err as Error\)\.message/, name);
  }
  assert.equal((fleet.match(/setError\(redactFleetOperationsError\(err, t\('fleet\.loadError'\)\)\);/g) ?? []).length, 1);
  assert.equal((fleet.match(/setActionError\(redactFleetOperationsError\(err, t\('fleet\.actionError'\)\)\);/g) ?? []).length, 6);
  assert.equal((fleet6.match(/setError\(redactFleetOperationsError\(err, t\('fleetV6\.loadError'\)\)\);/g) ?? []).length, 1);
  assert.equal((fleet8.match(/setError\(redactFleetOperationsError\(err, t\('fleetV8\.loadError'\)\)\);/g) ?? []).length, 1);
  assert.equal((overview.match(/setError\(redactFleetOperationsError\(err, t\('fleetOverview\.loadError'\)\)\);/g) ?? []).length, 1);
  assert.equal((schedule.match(/setError\(redactFleetOperationsError\(err, t\('fleetSchedule\./g) ?? []).length, 4);
});

test('persisted fleet diagnostics are redacted only for display and do not mutate records', () => {
  assert.ok(fleet.includes("redactFleetOperationsError(svc.lastError, t('fleet.loadError'))"));
  assert.ok(fleet6.includes("redactFleetOperationsError(bot.lastError, t('fleetV6.loadError'))"));
  assert.ok(fleet8.includes("redactFleetOperationsError(bot.lastError, t('fleetV8.loadError'))"));
  assert.ok(!/set(?:Error|ActionError)\(redactFleetOperationsError\((?:svc|bot)\.lastError/.test(fleet + fleet6 + fleet8));
  const original = { workspaceId: 'local-workspace', lastError: 'api_key=INLINE_PERSISTED_FLEET_KEY' };
  const display = redactDisplayValue(original);
  assert.deepEqual(display, { workspaceId: 'local-workspace', lastError: REDACTED_DISPLAY_VALUE });
  assert.equal(original.lastError, 'api_key=INLINE_PERSISTED_FLEET_KEY');
});

test('all Fleet dashboard error surfaces use stable atomic live-region semantics', () => {
  const assertive = [
    [fleet, 2, 'FleetView'],
    [fleet6, 1, 'FleetV6View'],
    [fleet8, 1, 'FleetV8View'],
    [overview, 1, 'FleetOverviewTab'],
    [schedule, 1, 'FleetScheduleTab'],
  ];
  for (const [source, count, name] of assertive) {
    assert.equal((source.match(/role="alert" aria-live="assertive" aria-atomic="true"/g) ?? []).length, count, name);
  }
  assert.match(fleet, /role="status" aria-live="polite" aria-atomic="true"/);
});

test('Fleet diagnostics redact credentials while retaining ordinary service errors', () => {
  const fallback = 'Fleet operation failed.';
  const secrets = [
    'Fleet probe failed: api_key=INLINE_FLEET_KEY',
    'Workspace process failed: Bearer INLINE_FLEET_BEARER',
    'Quota service failed: authorization: Basic INLINE_FLEET_BASIC',
    'Fleet node failed: https://node-user:INLINE_FLEET_PASSWORD@example.test/status',
    'Service error: session_id=INLINE_FLEET_SESSION',
    'Worker response ghp_0123456789abcdefghijkl',
  ];
  for (const message of secrets) {
    assert.equal(redactFleetOperationsError(new Error(message), fallback), REDACTED_DISPLAY_VALUE, message);
    assert.equal(redactFleetOperationsError(message, fallback), REDACTED_DISPLAY_VALUE, message);
  }
  for (const message of [
    'The workspace is stopped.',
    'No active placement plan exists.',
    'The node is degraded.',
    'auth: required',
  ]) {
    assert.equal(redactFleetOperationsError(new Error(message), fallback), message);
    assert.equal(redactFleetOperationsError(message, fallback), message);
  }
  assert.equal(redactFleetOperationsError({ message: 'token=INLINE_UNKNOWN' }, fallback), fallback);
  assert.equal(redactFleetOperationsError(new Error(''), fallback), fallback);
});
