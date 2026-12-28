import test from 'node:test';
import assert from 'node:assert/strict';
import { safePluginMarketplaceErrorMessage } from '../apps/desktop/src/renderer/components/pluginMarketplaceErrorRedaction.ts';
import { LatestMarketplaceRequest } from '../apps/desktop/src/renderer/components/pluginMarketplaceRequest.ts';

test('plugin marketplace keeps ordinary IPC diagnostics readable', () => {
  assert.equal(safePluginMarketplaceErrorMessage(new Error('Plugin catalog is unavailable'), 'Could not load plugins'), 'Plugin catalog is unavailable');
});

test('plugin marketplace redacts credentials in Error messages', () => {
  assert.equal(safePluginMarketplaceErrorMessage(new Error('provider rejected api_key=sk-live-1234567890'), 'Could not load plugins'), '<redacted>');
});

test('plugin marketplace redacts credentials in message-shaped IPC errors', () => {
  assert.equal(safePluginMarketplaceErrorMessage({ message: 'request failed Authorization: Bearer abc.def' }, 'Could not load plugins'), '<redacted>');
});

test('plugin marketplace uses a localized fallback for empty or unsupported errors', () => {
  assert.equal(safePluginMarketplaceErrorMessage({ code: 'EIPC' }, 'Could not load plugins'), 'Could not load plugins');
  assert.equal(safePluginMarketplaceErrorMessage('   ', 'Could not load plugins'), 'Could not load plugins');
});


test('marketplace request gate rejects an older response after a newer request starts', () => {
  const gate = new LatestMarketplaceRequest();
  gate.activate();
  const older = gate.begin();
  const newer = gate.begin();
  assert.equal(gate.isCurrent(older), false);
  assert.equal(gate.isCurrent(newer), true);
});

test('marketplace request gate rejects pending responses after view unmount', () => {
  const gate = new LatestMarketplaceRequest();
  gate.activate();
  const pending = gate.begin();
  gate.invalidate();
  assert.equal(gate.isCurrent(pending), false);
});

test('marketplace request gate can be activated again after an effect restart', () => {
  const gate = new LatestMarketplaceRequest();
  gate.activate();
  const beforeRestart = gate.begin();
  gate.invalidate();
  gate.activate();
  const afterRestart = gate.begin();
  assert.equal(gate.isCurrent(beforeRestart), false);
  assert.equal(gate.isCurrent(afterRestart), true);
});

test('plugin marketplace redacts query credentials with optional whitespace around the value', () => {
  for (const message of ['request https://local.test/path?key =X', 'request https://local.test/path?key= X']) {
    assert.equal(safePluginMarketplaceErrorMessage(message, 'Could not load plugins'), '<redacted>');
  }
});

test('plugin marketplace redacts URL userinfo and private-key blocks', () => {
  assert.equal(safePluginMarketplaceErrorMessage('fetch https://user:pass@example.test/plugin', 'Could not load plugins'), '<redacted>');
  assert.equal(
    safePluginMarketplaceErrorMessage('-----BEGIN PRIVATE KEY-----\\nZmFrZQ==\\n-----END PRIVATE KEY-----', 'Could not load plugins'),
    '<redacted>',
  );
});
