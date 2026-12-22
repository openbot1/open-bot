import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const smoke = readFileSync(new URL('./mcp-marketplace-view-v067a-smoke.test.mjs', import.meta.url), 'utf8');

test('MCP marketplace Electron smoke uses a per-run Chromium port, not a PID-derived fixed port', () => {
  assert.ok(smoke.includes("'--remote-debugging-port=0'"), 'Chromium must allocate its own free debugging port');
  assert.ok(smoke.includes("readDevToolsPort(electronUserDataDir)"), 'the allocated port must be read using the shared validated active-port helper');
  assert.ok(smoke.includes("const electronUserDataDir = path.join(xdgDir, 'electron-user-data')"), 'the smoke must use its isolated CDP profile');
  assert.ok(smoke.includes("`--user-data-dir=${electronUserDataDir}`"), 'Electron must receive the same isolated profile path');
  assert.doesNotMatch(smoke, /const CDP_PORT\s*=/, 'fixed PID-derived CDP ports can collide with parallel renderer smokes');
});

test('MCP marketplace CDP startup failures retain process and target diagnostics', () => {
  for (const fragment of [
    'child.stderr.on(\'data\'',
    'childSpawnError',
    'childExit',
    'stderrTail=',
    'lastFetchError=',
    'DevToolsActivePort=',
    'targets=',
    'AbortSignal.timeout(1_500)',
  ]) {
    assert.ok(smoke.includes(fragment), 'missing actionable CDP startup diagnostic: ' + fragment);
  }
});
