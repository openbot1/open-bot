import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpMarketplaceView.tsx', import.meta.url),
  'utf8',
);
const pluginLoader = source.slice(
  source.indexOf('const loadPlugins = async () => {'),
  source.indexOf('/** v0.94a: the version a Downgrade button', source.indexOf('const loadPlugins = async () => {')),
);
const downgradeLoader = source.slice(
  source.indexOf('const loadDowngradeInfos = async'),
  source.indexOf('/** v0.94a: the version a Downgrade button', source.indexOf('const loadDowngradeInfos = async')),
);
const trustedKeyLoader = source.slice(
  source.indexOf('const loadTrustedKeys = async () => {'),
  source.indexOf('useEffect(() => {', source.indexOf('const loadTrustedKeys = async () => {')),
);
const mountLifecycle = source.slice(
  source.indexOf('useEffect(() => {\n    mountedRef.current = true;'),
  source.indexOf('useEffect(() => {\n    void loadPlugins();', source.indexOf('useEffect(() => {\n    mountedRef.current = true;')),
);
const initialPluginLoadEffect = source.slice(
  source.indexOf('useEffect(() => {\n    void loadPlugins();'),
  source.indexOf('useEffect(() => {\n    serverLoadGeneration.current', source.indexOf('useEffect(() => {\n    void loadPlugins();')),
);
const pluginPanel = source.slice(
  source.indexOf("{tab === 'plugins' && ("),
  source.indexOf('{pendingConfirm &&', source.indexOf("{tab === 'plugins' && (")),
);

test('plugin catalogue distinguishes loading, failed reads, empty success and retry', () => {
  assert.match(pluginLoader, /if \(!mountedRef\.current\) return/);
  assert.match(pluginLoader, /const requestId = \+\+pluginLoadGeneration\.current/);
  assert.match(pluginLoader, /requestId === pluginLoadGeneration\.current/);
  assert.match(pluginLoader, /setPluginLoading\(true\)/);
  assert.match(pluginLoader, /setPluginLoadError\(e instanceof Error \? e\.message : t\('mcp\.loadError'\)\)/);
  assert.match(pluginLoader, /if \(isCurrent\(\)\) setPluginLoading\(false\)/);
  assert.match(pluginPanel, /plugin-marketplace-loading/);
  assert.match(pluginPanel, /plugin-marketplace-load-error/);
  assert.match(pluginPanel, /plugin-marketplace-retry/);
  assert.match(pluginPanel, /!pluginLoading && !pluginLoadError && plugins\.length === 0/);
  assert.doesNotMatch(pluginPanel, /\{plugins\.length === 0 && <p className="empty">\{t\('plugin\.empty'\)\}/);
});

test('downgrade metadata is scoped to both the plugin-list request and its own generation', () => {
  assert.match(downgradeLoader, /const requestId = \+\+pluginDowngradeGeneration\.current/);
  assert.match(downgradeLoader, /pluginRequestId === pluginLoadGeneration\.current/);
  assert.match(downgradeLoader, /requestId === pluginDowngradeGeneration\.current/);
  assert.match(downgradeLoader, /Promise\.allSettled/);
  assert.match(downgradeLoader, /if \(!isCurrent\(\)\) return/);
});

test('trusted-key refresh and retry cannot publish after unmount or replace a newer response', () => {
  assert.match(trustedKeyLoader, /if \(!mountedRef\.current\) return/);
  assert.match(trustedKeyLoader, /const requestId = \+\+trustedKeysGeneration\.current/);
  assert.match(trustedKeyLoader, /requestId === trustedKeysGeneration\.current/);
  assert.match(trustedKeyLoader, /if \(isCurrent\(\)\) setTrustedKeys\(keys\)/);
  assert.match(trustedKeyLoader, /if \(isCurrent\(\)\) setTrustedKeysLoading\(false\)/);
  assert.match(trustedKeyLoader, /setTrustedKeysError[\s\S]*?if \(isCurrent\(\)\) \{/);
});

test('initial plugin reads start only after the mounted lifecycle is established', () => {
  assert.ok(mountLifecycle.length > 0, 'mount lifecycle effect must remain present');
  assert.ok(initialPluginLoadEffect.length > 0, 'initial plugin-load effect must remain present');
  assert.ok(source.indexOf('useEffect(() => {\n    mountedRef.current = true;') <
    source.indexOf('useEffect(() => {\n    void loadPlugins();'));
  for (const generation of ['pluginLoadGeneration', 'pluginDowngradeGeneration', 'trustedKeysGeneration']) {
    assert.ok(mountLifecycle.includes(generation + '.current += 1'), generation + ' must be invalidated during cleanup');
  }
});
