import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('MCP Marketplace IPC and probe errors are redacted before entering UI error surfaces', () => {
  const source = read('../apps/desktop/src/renderer/components/McpMarketplaceView.tsx');
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal(source.split("String(redactToolEventValue(e instanceof Error ? e.message : t('mcp.loadError')))").length - 1, 13);
  assert.equal(source.split("String(redactToolEventValue(e instanceof Error ? e.message : t('plugin.trustedKeysLoadError')))").length - 1, 2);
  assert.ok(source.includes("message: String(redactToolEventValue(probe.error ?? ''))"));
  assert.ok(!source.includes("e instanceof Error ? e.message : t('mcp.loadError')"));
  assert.ok(!source.includes("e instanceof Error ? e.message : t('plugin.trustedKeysLoadError')"));
  assert.ok(!source.includes("message: probe.error ?? ''"));
});

test('A2A trust, send and verification errors are redacted before entering the error banner', () => {
  const source = read('../apps/desktop/src/renderer/components/A2aClientView.tsx');
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal(source.split("String(redactToolEventValue(e instanceof Error ? e.message : t('a2a.loadError')))").length - 1, 5);
  assert.ok(!source.includes("e instanceof Error ? e.message : t('a2a.loadError')"));
});
