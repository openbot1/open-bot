import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('MCP server catalogue, installed list and update check are latest-wins per selected bot', () => {
  assert.match(source, /const serverLoadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+serverLoadGeneration\.current/);
  assert.match(source, /requestId === serverLoadGeneration\.current/);
  assert.match(source, /activeBotIdRef\.current === id/);
  assert.match(source, /if \(!isCurrent\(\)\) return;/);
});

test('MCP selection change clears previous bot data and invalidates old reads', () => {
  assert.match(source, /serverLoadGeneration\.current \+= 1;\s*setInstalled\(\[\]\);\s*setUpdates\(\{\}\);/);
  assert.match(source, /mountedRef\.current = false;[\s\S]*?serverLoadGeneration\.current \+= 1;/);
});

test('MCP stale errors and loading completion do not overwrite a newer bot snapshot', () => {
  assert.match(source, /catch \(e\) \{\s*if \(isCurrent\(\)\) setError/);
  assert.match(source, /if \(isCurrent\(\)\) setLoading\(false\)/);
  assert.match(source, /if \(isCurrent\(\)\) setUpdates/);
});

test('MCP load and retry preserve the existing bot-specific list IPC calls', () => {
  assert.match(source, /window\.openBot\.listMcpMarketplace\(\)/);
  assert.match(source, /window\.openBot\.listMcpInstalled\(id\)/);
  assert.match(source, /window\.openBot\.checkMcpUpdates\(id\)/);
  assert.match(source, /onClick=\{\(\) => void load\(botId\)\}/);
});
