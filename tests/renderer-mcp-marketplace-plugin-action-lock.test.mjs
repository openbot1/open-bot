import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpMarketplaceView.tsx', import.meta.url),
  'utf8',
);
const lock = source.slice(
  source.indexOf('const beginPluginMutation ='),
  source.indexOf('/** v0.89a: stage a plugin', source.indexOf('const beginPluginMutation =')),
);
const names = [
  'doInstallPlugin',
  'doUpdatePlugin',
  'doUninstallPlugin',
  'doDowngrade',
  'doAddTrustedKey',
  'doRemoveTrustedKey',
];
const handlers = Object.fromEntries(names.map((name) => {
  const start = source.indexOf(`const ${name} = async`);
  const next = source.indexOf('\n  const ', start + 1);
  return [name, source.slice(start, next < 0 ? source.length : next)];
}));
const pluginPanel = source.slice(
  source.indexOf("{tab === 'plugins' && ("),
  source.indexOf('{pendingConfirm &&', source.indexOf("{tab === 'plugins' && (")),
);

test('plugin and trust mutations share a synchronous single-flight guard', () => {
  assert.match(lock, /if \(!mountedRef\.current \|\| pluginMutationInFlight\.current\) return null/);
  assert.match(lock, /pluginMutationInFlight\.current = true/);
  assert.match(lock, /setPluginMutationBusy\(true\)/);
  assert.match(lock, /requestId === pluginMutationGeneration\.current/);
  assert.match(lock, /finishPluginMutation/);
  for (const name of names) {
    assert.match(handlers[name], /beginPluginMutation\(\)/, name + ' must acquire the shared lock');
    assert.match(handlers[name], /finishPluginMutation\(mutationId\)/, name + ' must release the shared lock');
  }
});

test('mutation completions guard renderer state after unmount while backend operations finish', () => {
  for (const name of names) {
    assert.match(handlers[name], /isCurrentPluginMutation\(mutationId\)/, name + ' must guard renderer state');
    assert.match(handlers[name], /finally[\s\S]*finishPluginMutation\(mutationId\)/, name + ' must release in finally');
  }
});

test('all plugin and trust mutation controls are disabled while the shared lock is held', () => {
  assert.match(pluginPanel, /disabled=\{pluginBusy \|\| pluginMutationBusy\}/);
  assert.match(pluginPanel, /disabled=\{pluginBusy \|\| pluginMutationBusy \|\| downgradeBusyId === plugin\.id\}/);
  assert.match(pluginPanel, /disabled=\{pluginMutationBusy \|\| removeKeyBusyId === key\.keyId\}/);
  assert.match(pluginPanel, /disabled=\{pluginMutationBusy \|\| addKeyBusy \|\| !newKeyPem\.trim\(\)\}/);
  assert.match(pluginPanel, /plugin-add-key-pem[\s\S]*?disabled=\{pluginMutationBusy \|\| addKeyBusy\}/);
  assert.match(pluginPanel, /plugin-add-key-label[\s\S]*?disabled=\{pluginMutationBusy \|\| addKeyBusy\}/);
});

test('unmount invalidates the shared plugin mutation owner and releases the in-memory lock', () => {
  const cleanup = source.slice(
    source.indexOf('useEffect(() => {\n    mountedRef.current = true;'),
    source.indexOf('useEffect(() => {\n    void loadPlugins();'),
  );
  assert.match(cleanup, /pluginMutationGeneration\.current \+= 1/);
  assert.match(cleanup, /pluginMutationInFlight\.current = false/);
});
