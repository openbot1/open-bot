import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/PluginMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Plugin Marketplace IPC errors and queued install errors are redacted before display', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes("setError(String(redactToolEventValue((err as Error).message || t('pluginMarketplace.loadError'))))"));
  assert.ok(source.includes("setActionError(String(redactToolEventValue((err as Error).message || t('pluginMarketplace.toggleError'))))"));
  assert.ok(source.includes("setActionError(String(redactToolEventValue((err as Error).message || t('pluginMarketplace.installError'))))"));
  assert.ok(source.includes("{q.error ? ` (${String(redactToolEventValue(q.error))})` : ''}"));
  assert.ok(!source.includes("setError((err as Error).message || t('pluginMarketplace.loadError'))"));
  assert.ok(!source.includes("setActionError((err as Error).message || t('pluginMarketplace.toggleError'))"));
  assert.ok(!source.includes("setActionError((err as Error).message || t('pluginMarketplace.installError'))"));
  assert.ok(!source.includes('{q.error ? ` (${q.error})` : \'\'}'));
});
