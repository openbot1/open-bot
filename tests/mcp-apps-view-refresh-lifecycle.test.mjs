import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../apps/desktop/src/renderer/components/McpAppsView.tsx', import.meta.url), 'utf8');

test('MCP Apps list refreshes are last-request-wins', () => {
  assert.ok(source.includes('const refreshRequestIdRef = useRef(0);'));
  assert.match(source, /const requestId = \\+\\+refreshRequestIdRef\\.current;/);
  assert.match(source, /const isCurrent = \\(\\) => mountedRef\\.current && refreshRequestIdRef\\.current === requestId;/);
  assert.match(source, /const nextApps = await window\\.openBot\\.listMcpApps\\(\\);\\s*if \\(!isCurrent\\(\\)\\) return;\\s*setApps\\(nextApps\\);/);
});

test('MCP Apps invalidates pending list refreshes on unmount', () => {
  assert.match(source, /mountedRef\\.current = true;\\s*void refresh\\(\\);\\s*return \\(\\) => \\{\\s*mountedRef\\.current = false;\\s*refreshRequestIdRef\\.current \\+= 1;/);
});

test('MCP Apps pushed updates supersede older in-flight list refreshes', () => {
  assert.match(source, /onMcpAppsChanged\\(\\(next\\) => \\{\\s*\\/\\/ A pushed update is newer than any list request already in flight\\.\\s*refreshRequestIdRef\\.current \\+= 1;\\s*setApps\\(next\\);\\s*setLoading\\(false\\);/);
});

test('MCP Apps loading state is announced politely', () => {
  assert.ok(source.includes(`<p className="empty" role="status" aria-live="polite">{t('mcpApps.loading')}</p>`));
});
