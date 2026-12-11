import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('MCP tools probes keep independent loading state and generations per server', () => {
  assert.match(source, /const \[toolsLoadingIds, setToolsLoadingIds\] = useState<string\[\]>\(\[\]\)/);
  assert.match(source, /const probeGeneration = useRef<Record<string, number>>\(\{\}\)/);
  assert.match(source, /const requestId = \(probeGeneration\.current\[server\.id\] \?\? 0\) \+ 1/);
  assert.match(source, /toolsLoadingIds\.includes\(server\.id\)/);
  assert.match(source, /setToolsLoadingIds\(\(prev\) => prev\.filter\(\(id\) => id !== server\.id\)\)/);
});

test('MCP probe success/error only publishes from the current mounted request', () => {
  assert.equal((source.match(/!mountedRef\.current \|\| requestId !== probeGeneration\.current\[server\.id\]/g) || []).length, 2);
  assert.match(source, /if \(mountedRef\.current && requestId === probeGeneration\.current\[server\.id\]\)/);
});

test('MCP probe cleanup invalidates each server request on unmount', () => {
  assert.match(source, /for \(const serverId of Object\.keys\(probeGeneration\.current\)\)\s*\{\s*probeGeneration\.current\[serverId\] \+= 1;/);
  assert.doesNotMatch(source, /toolsLoadingId, setToolsLoadingId/);
});

test('MCP tool probe button is loading only for its own server', () => {
  assert.match(source, /const probing = toolsLoadingIds\.includes\(server\.id\)/);
  assert.match(source, /disabled=\{probing\}/);
});
