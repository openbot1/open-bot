import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpAppsView.tsx', import.meta.url),
  'utf8',
);

test('MCP Apps serializes open-sample and close-app mutations through one synchronous guard', () => {
  assert.match(source, /const actionInFlight = useRefassert.match(source, /if \(\\s*!mountedRef\\.current\\s*\\|\\|\\s*actionInFlight\\.current\\s*\\|\\|/);(false\)/);
  assert.match(source, /if \(!mountedRef\.current \|\| actionInFlight\.current \|\|/);
  assert.match(source, /actionInFlight\.current = true;/);
  assert.match(source, /actionInFlight\.current = false;/);
});

test('MCP Apps action results, errors, and busy state do not update after unmount', () => {
  assert.match(source, /await window\.openBot\.openMcpApp\([\s\S]*?\);\s*if \(!mountedRef\.current\) return;/);
  assert.match(source, /await window\.openBot\.closeMcpApp\(id\);\s*if \(!mountedRef\.current\) return;/);
  assert.match(source, /catch \(err\) \{\s*if \(!mountedRef\.current\) return;\s*setError/);
  assert.match(source, /if \(mountedRef\.current\) setBusy\(false\)/);
});

test('MCP Apps push events arriving after unmount are ignored', () => {
  assert.match(
    source,
    /onMcpAppsChanged\(\(next\) => \{\s*if \(!mountedRef\.current\) return;\s*\/\/ IPC push state/,
  );
});

test('MCP Apps keeps the parent refresh generation guard and selected-detail cancellation', () => {
  assert.match(source, /requestId !== appsLoadGeneration\.current/);
  assert.match(source, /let cancelled = false;[\s\S]*?if \(!cancelled\) setSelected\(full\)/);
});
