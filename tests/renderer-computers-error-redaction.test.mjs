import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/computersErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const { REDACTED_DISPLAY_VALUE, redactDisplayValue, redactComputerErrorMessage } = await import(helperUrl);
const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ComputersView.tsx', import.meta.url),
  'utf8',
);

test('all 12 Computers probe/list/action exception sinks use canonical redaction', () => {
  assert.ok(source.includes("import { redactComputerErrorMessage } from './computersErrorRedaction';"));
  assert.equal((source.match(/setError\(redactComputerErrorMessage\(err, t\('computers\.loadError'\)\)\);/g) ?? []).length, 1);
  assert.equal((source.match(/setActionError\(redactComputerErrorMessage\(err, t\('computers\.actionError'\)\)\);/g) ?? []).length, 11);
  assert.doesNotMatch(source, /\(err as Error\)\.message/);
  assert.doesNotMatch(source, /window\.openBot\.[^\n]*redactComputerErrorMessage/);
});

test('persisted computer.lastError is redacted only at render time and uses a polite status', () => {
  assert.ok(source.includes("redactComputerErrorMessage(computer.lastError, t('computers.actionError'))"));
  assert.doesNotMatch(source, /<small>\{computer\.lastError\}<\/small>/);
  assert.match(source, /role="status" aria-live="polite" aria-atomic="true">\s*<small>\{redactComputerErrorMessage\(computer\.lastError/);
  const original = { id: 'local-computer', lastError: 'api_key=INLINE_PERSISTED_COMPUTER_KEY' };
  const display = redactDisplayValue(original);
  assert.deepEqual(display, { id: 'local-computer', lastError: REDACTED_DISPLAY_VALUE });
  assert.equal(original.lastError, 'api_key=INLINE_PERSISTED_COMPUTER_KEY');
});

test('Computers error and action banners are atomic assertive alerts', () => {
  const alerts = source.match(/className="computers-view__alert computers-view__alert--error" role="alert" aria-live="assertive" aria-atomic="true"/g) ?? [];
  assert.equal(alerts.length, 2);
});

test('computer failures redact credentials and retain useful ordinary diagnostics', () => {
  const fallback = 'Computer operation failed.';
  const secrets = [
    'Computer probe failed: api_key=INLINE_COMPUTER_API_KEY',
    'Computer runtime failed: Bearer INLINE_COMPUTER_BEARER',
    'Workspace action failed: authorization: Basic INLINE_COMPUTER_BASIC',
    'Guest agent failed: https://guest-user:INLINE_COMPUTER_PASSWORD@example.test/health',
    'Computer state failed: session_id=INLINE_COMPUTER_SESSION',
    'Local backend failed ghp_0123456789abcdefghijkl',
  ];
  for (const message of secrets) {
    assert.equal(redactComputerErrorMessage(new Error(message), fallback), REDACTED_DISPLAY_VALUE, message);
    assert.equal(redactComputerErrorMessage(message, fallback), REDACTED_DISPLAY_VALUE, message);
  }
  for (const message of [
    'The computer is paused.',
    'The guest agent is not installed.',
    'No queue entry is available.',
    'auth: required',
  ]) {
    assert.equal(redactComputerErrorMessage(new Error(message), fallback), message);
    assert.equal(redactComputerErrorMessage(message, fallback), message);
  }
  assert.equal(redactComputerErrorMessage({ message: 'token=INLINE_UNKNOWN' }, fallback), fallback);
  assert.equal(redactComputerErrorMessage(new Error(''), fallback), fallback);
});
