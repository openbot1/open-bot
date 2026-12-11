import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpAppsView.tsx', import.meta.url),
  'utf8',
);

test('MCP Apps serializes open-sample and close-app mutations through one synchronous guard', () => {
  assert.ok(source.includes('const actionInFlight = useRef(false)'));
  assert.ok(source.includes('actionInFlight.current = true;'));
  assert.ok(source.includes('actionInFlight.current = false;'));
  assert.ok(source.includes('actionInFlight.current ||'));
});

test('MCP Apps action results and errors are guarded after unmount', () => {
  assert.ok(source.includes('await window.openBot.openMcpApp({'));
  assert.ok(source.includes('await window.openBot.closeMcpApp(id);'));
  assert.ok(source.includes('if (!mountedRef.current) return;'));
  assert.ok(source.includes('if (mountedRef.current) setBusy(false)'));
});

test('MCP Apps push events arriving after unmount are ignored', () => {
  assert.ok(source.includes("onMcpAppsChanged((next) => {\n      if (!mountedRef.current) return;"));
});

test('MCP Apps keeps the parent refresh generation guard and selected-detail cancellation', () => {
  assert.ok(source.includes('requestId !== appsLoadGeneration.current'));
  assert.ok(source.includes('let cancelled = false;'));
  assert.ok(source.includes('if (!cancelled) setSelected(full)'));
});
