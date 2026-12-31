import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/integrationOperationsErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const { REDACTED_DISPLAY_VALUE, redactDisplayValue, redactIntegrationErrorMessage } = await import(helperUrl);

const channels = readFileSync(new URL('../apps/desktop/src/renderer/components/ChannelsView.tsx', import.meta.url), 'utf8');
const a2a = readFileSync(new URL('../apps/desktop/src/renderer/components/A2aNetworkSettings.tsx', import.meta.url), 'utf8');

test('all seven ChannelsView and both A2A network exception displays use canonical redaction', () => {
  assert.ok(channels.includes("import { redactIntegrationErrorMessage } from './integrationOperationsErrorRedaction';"));
  assert.equal((channels.match(/setError\(redactIntegrationErrorMessage\(err, t\('channels\./g) ?? []).length, 7);
  assert.doesNotMatch(channels, /setError\(err instanceof Error\s*\?\s*err\.message/);

  assert.ok(a2a.includes("import { redactIntegrationErrorMessage } from './integrationOperationsErrorRedaction';"));
  assert.equal((a2a.match(/setError\(redactIntegrationErrorMessage\(e, tRef\.current\('a2a\.v097\.networkLoadError'\)\)\);/g) ?? []).length, 2);
  assert.doesNotMatch(a2a, /setError\(e instanceof Error\s*\?\s*e\.message/);
  assert.doesNotMatch(channels + a2a, /window\.openBot\.[^\n]*redactIntegrationErrorMessage/);
});

test('Channels and A2A error banners are atomic assertive live regions', () => {
  assert.match(channels, /className="channels-error" role="alert" aria-live="assertive" aria-atomic="true">\{error\}<\/div>/);
  assert.match(a2a, /className="error" role="alert" aria-live="assertive" aria-atomic="true">\{error\}<\/p>/);
});

test('integration operation errors mask credentials but preserve ordinary diagnostics', () => {
  const fallback = 'Network operation failed.';
  const fixtures = [
    'Channel create failed: api_key=INLINE_CHANNEL_KEY',
    'Channel update failed: Bearer INLINE_CHANNEL_TOKEN',
    'Message delivery failed: https://user:INLINE_CHANNEL_PASSWORD@example.test/api',
    'A2A network policy request failed: authorization: Basic INLINE_A2A_BASIC_SECRET',
    'A2A peer handshake failed: session_id=INLINE_A2A_SESSION',
    'Channel provider failed: ghp_0123456789abcdefghijkl',
  ];
  for (const message of fixtures) {
    assert.equal(redactIntegrationErrorMessage(new Error(message), fallback), REDACTED_DISPLAY_VALUE, message);
  }
  for (const message of [
    'The channel is not available.',
    'No responders are configured.',
    'The network policy could not be loaded.',
    'auth: required',
  ]) {
    assert.equal(redactIntegrationErrorMessage(new Error(message), fallback), message);
  }
  assert.equal(redactIntegrationErrorMessage({ message: 'token=INLINE_UNKNOWN' }, fallback), fallback);
  assert.equal(redactIntegrationErrorMessage(null, fallback), fallback);
  assert.equal(redactIntegrationErrorMessage(new Error(''), fallback), fallback);
});

test('integration redaction is display-only and does not mutate IPC data', () => {
  const original = { channel: 'local-team', authorization: 'Bearer INLINE_SOURCE_TOKEN' };
  const display = redactDisplayValue(original);
  assert.deepEqual(display, { channel: 'local-team', authorization: REDACTED_DISPLAY_VALUE });
  assert.equal(original.authorization, 'Bearer INLINE_SOURCE_TOKEN');
  assert.ok(channels.includes('window.openBot.createChannel('));
  assert.ok(channels.includes('window.openBot.sendChannelMessage('));
  assert.ok(a2a.includes('window.openBot.getA2aNetworkPolicy('));
});
