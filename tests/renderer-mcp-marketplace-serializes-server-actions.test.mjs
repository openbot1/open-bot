import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('MCP server install/update/uninstall share one synchronous action lock', () => {
  assert.match(source, /const serverActionInFlight = useRef\(false\)/);
  assert.match(source, /const serverActionGeneration = useRef\(0\)/);
  assert.match(source, /const beginServerAction = \(/);
  assert.match(source, /serverActionInFlight\.current = true;/);
  assert.match(source, /const finishServerAction = \(requestId: number\) =>/);
});

test('all three MCP server mutations use the shared lock and capture the selected bot', () => {
  const names = ['doInstall','doUpdate','doUninstall'];
  for (const name of names) {
    const start = source.indexOf(`const ${name} = async`);
    assert.ok(start >= 0, `expected ${name}`);
    const next = source.indexOf('\n  const ', start + 10);
    const handler = source.slice(start, next < 0 ? source.length : next);
    assert.match(handler, /beginServerAction\(server\.id, botId\)/);
    assert.match(handler, /finishServerAction\(action\.requestId\)/);
    assert.match(handler, /isCurrentServerAction\(action\)/);
  }
});

test('MCP server install approval, update check and uninstall cannot publish to a different bot', () => {
  assert.match(source, /await window\.openBot\.approveMarketplace\([\s\S]*?\);\s*if \(!isCurrentServerAction\(action\)\) return;/);
  assert.match(source, /await window\.openBot\.checkMcpUpdates\(action\.botId\);\s*if \(isCurrentServerAction\(action\)\)/);
  assert.match(source, /await window\.openBot\.uninstallMcpServer\(server\.id, action\.botId\);\s*if \(!isCurrentServerAction\(action\)\) return;/);
});

test('MCP server row controls use the global busy slot while preserving plugin/key busy states', () => {
  assert.equal((source.match(/disabled=\{busyId !== null\}/g) || []).length, 3);
  assert.doesNotMatch(source, /disabled=\{busyId === server\.id\}/);
  assert.match(source, /disabled=\{pluginBusy \|\|/);
  assert.match(source, /disabled=\{removeKeyBusyId === key\.keyId\}/);
});
