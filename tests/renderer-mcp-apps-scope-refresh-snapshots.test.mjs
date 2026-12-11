import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpAppsView.tsx', import.meta.url),
  'utf8',
);

test('MCP Apps refresh publishes only the newest mounted list snapshot', () => {
  assert.match(source, /const appsLoadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+appsLoadGeneration\.current/);
  assert.match(source, /const next = await window\.openBot\.listMcpApps\(\);\s*if \(!mountedRef\.current \|\| requestId !== appsLoadGeneration\.current\) return;\s*setApps\(next\)/);
});

test('MCP Apps push events supersede older in-flight list snapshots', () => {
  assert.match(source, /onMcpAppsChanged\(\(next\) => \{\s*if \(!mountedRef\.current\) return;\s*\/\/ IPC push state is newer than every outstanding list snapshot\.\s*appsLoadGeneration\.current \+= 1;\s*setApps\(next\)/);
});

test('MCP Apps refresh errors and loading completion are protected against stale requests', () => {
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== appsLoadGeneration\.current\) return;\s*setError\(t\('mcpApps\.openFailed'/);
  assert.match(source, /if \(mountedRef\.current && requestId === appsLoadGeneration\.current\) setLoading\(false\)/);
});

test('MCP Apps invalidates list refreshes on unmount and retains its per-selection detail cancellation', () => {
  assert.match(source, /mountedRef\.current = false;\s*appsLoadGeneration\.current \+= 1;/);
  assert.match(source, /let cancelled = false;[\s\S]*?if \(!cancelled\) setSelected\(full\)/);
  assert.match(source, /return \(\) => \{\s*cancelled = true;\s*\};/);
});
