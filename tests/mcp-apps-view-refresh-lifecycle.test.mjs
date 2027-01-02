import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../apps/desktop/src/renderer/components/McpAppsView.tsx', import.meta.url), 'utf8');

test('MCP Apps list refreshes are last-request-wins', () => {
  assert.ok(source.includes('const requestId = ++refreshRequestIdRef.current;'));
  assert.ok(source.includes('const isCurrent = () => mountedRef.current && refreshRequestIdRef.current === requestId;'));
  assert.ok(source.includes('const nextApps = await window.openBot.listMcpApps();'));
  assert.ok(source.includes('if (!isCurrent()) return;'));
  assert.ok(source.includes('setApps(nextApps);'));
});

test('MCP Apps invalidates pending list refreshes on unmount', () => {
  assert.ok(source.includes('mountedRef.current = true;'));
  assert.ok(source.includes('mountedRef.current = false;'));
  assert.ok(source.includes('refreshRequestIdRef.current += 1;'));
});

test('MCP Apps pushed updates supersede older in-flight list refreshes and settle loading', () => {
  assert.ok(source.includes('refreshRequestIdRef.current += 1;\n      setApps(next);\n      setLoading(false);'));
});

test('MCP Apps loading state is announced politely', () => {
  assert.ok(source.includes('role="status"'));
  assert.ok(source.includes('aria-live="polite"'));
  assert.ok(source.includes('aria-atomic="true"'));
  assert.ok(source.includes("{loading ? t('mcpApps.loading') : ''}"));
  assert.ok(!source.includes('<p className="empty" role="status"'), 'loading status must be persistent, not conditional');
});
