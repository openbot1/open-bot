import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpAppsView.tsx', import.meta.url),
  'utf8',
);

test('MCP Apps pushed catalog snapshots revoke prior run approval', () => {
  const start = source.indexOf('return window.openBot.onMcpAppsChanged');
  const end = source.indexOf('}, []);', start);
  const body = source.slice(start, end);
  assert.ok(body.includes('setApprovedId(null);'));
});

test('MCP Apps selection clears old detail before requesting the next app', () => {
  const start = source.indexOf('useEffect(() => {\n    if (selectedId === null)');
  const end = source.indexOf('}, [selectedId, t]);', start);
  const body = source.slice(start, end);
  assert.ok(body.indexOf('setSelected(null);') < body.indexOf('window.openBot.getMcpApp(selectedId)'));
});

test('MCP Apps action lifecycle is serialized and invalidated on unmount', () => {
  assert.ok(source.includes('const actionInFlightRef = useRef(false);'));
  assert.ok(source.includes('const actionGenerationRef = useRef(0);'));
  assert.ok(source.includes('if (!mountedRef.current || actionInFlightRef.current) return null;'));
  assert.match(source, /mountedRef\.current = false;\s*refreshRequestIdRef\.current \+= 1;\s*actionGenerationRef\.current \+= 1;\s*actionInFlightRef\.current = false;/);
});

test('MCP Apps push updates are ignored after unmount', () => {
  assert.ok(source.includes('if (!mountedRef.current) return;'));
});

test('Sample app completion cannot select or report errors after unmount', () => {
  const start = source.indexOf('const openSample = async');
  const end = source.indexOf('const closeApp', start);
  const body = source.slice(start, end);
  assert.ok(body.includes('if (!isActionCurrent(requestId)) return;'));
  assert.ok(body.includes('if (isActionCurrent(requestId)) setError('));
  assert.ok(body.includes('finishAction(requestId);'));
});

test('Close app completion cannot clear a newer selection or update an unmounted view', () => {
  const start = source.indexOf('const closeApp = async');
  const end = source.indexOf('// v1.05: security review', start);
  const body = source.slice(start, end);
  assert.ok(body.includes('if (!isActionCurrent(requestId)) return;'));
  assert.ok(body.includes('setSelectedId((current) => current === id ? null : current)'));
  assert.ok(body.includes('setApprovedId((current) => current === id ? null : current)'));
  assert.ok(body.includes('if (isActionCurrent(requestId)) setError('));
  assert.ok(body.includes('finishAction(requestId);'));
});
