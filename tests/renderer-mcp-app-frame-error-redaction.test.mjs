import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/mcpAppFrameErrorRedaction.ts', import.meta.url))],
  bundle: true, format: 'esm', platform: 'node', target: 'node24', write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const { REDACTED_DISPLAY_VALUE, safeMcpAppFrameError } = await import(helperUrl);
const source = readFileSync(new URL('../apps/desktop/src/renderer/components/McpAppFrame.tsx', import.meta.url), 'utf8');

test('sandbox-originated app errors and host callback failures use display-only redaction', () => {
  assert.ok(source.includes("import { safeMcpAppFrameError } from './mcpAppFrameErrorRedaction';"));
  assert.equal((source.match(/safeMcpAppFrameError\(/g) ?? []).length, 3);
  assert.ok(source.includes("safeMcpAppFrameError(rec['message'], t('mcpAppsTasks.appError'))"));
  assert.equal((source.match(/reply\(null, safeMcpAppFrameError\(err, t\('mcpAppsTasks\.appError'\)\)\)/g) ?? []).length, 2);
  assert.doesNotMatch(source, /\(err as Error\)\.message/);
});

test('credential-bearing errors are redacted while ordinary failures and localized fallbacks survive', () => {
  const fallback = 'The app request could not be completed.';
  const secrets = [
    'Tool call failed: api_key=INLINE_MCP_TOOL_KEY',
    'Provider replied: Bearer INLINE_MCP_BEARER',
    'MCP data lookup failed: https://app-user:INLINE_MCP_PASSWORD@example.test/data',
    'Request rejected: authorization: Basic INLINE_MCP_BASIC',
    'App session failed: session_id=INLINE_MCP_SESSION',
  ];
  for (const value of secrets) {
    assert.equal(safeMcpAppFrameError(value, fallback), REDACTED_DISPLAY_VALUE);
    assert.equal(safeMcpAppFrameError(new Error(value), fallback), REDACTED_DISPLAY_VALUE);
  }
  for (const value of ['MCP server is unavailable.', 'The requested tool is not enabled.', 'The app data is no longer available.']) {
    assert.equal(safeMcpAppFrameError(value, fallback), value);
    assert.equal(safeMcpAppFrameError(new Error(value), fallback), value);
  }
  for (const value of [null, undefined, {}, { message: 'token=INLINE_UNKNOWN' }, new Error('')]) {
    assert.equal(safeMcpAppFrameError(value, fallback), fallback);
  }
});

test('MCP App frame errors retain atomic assertive semantics without changing the sandbox protocol', () => {
  assert.match(source, /<p role="alert" aria-live="assertive" aria-atomic="true" data-testid="mcp-app-frame-error"/);
  assert.ok(source.includes("event.origin !== 'null' && event.origin !== ''"));
  assert.ok(source.includes("rec['sessionId'] !== session.sessionId || rec['nonce'] !== session.nonce"));
  assert.ok(source.includes("const REQUEST_ACTIONS: readonly string[] = ['tool-call', 'notify', 'close', 'get-data', 'link-open']"));
  assert.ok(source.includes('sandbox="allow-scripts"'));
  assert.ok(source.includes('MCP_APP_SANDBOX'));
  assert.ok(source.includes('reply(null, safeMcpAppFrameError'));
});
