import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/routerV29ErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const { REDACTED_DISPLAY_VALUE, redactDisplayValue, redactRouterHealthError } = await import(helperUrl);
const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/RouterV29Panel.tsx', import.meta.url),
  'utf8',
);

test('Router v29 provider probe diagnostics are sanitized at the renderer display boundary', () => {
  assert.ok(source.includes("import { redactRouterHealthError } from './routerV29ErrorRedaction';"));
  assert.equal((source.match(/redactRouterHealthError\(h\.lastError\)/g) ?? []).length, 1);
  assert.doesNotMatch(source, /\$\{h\.lastError\}/);
  assert.doesNotMatch(source, /window\.openBot\.[^\n]*redactRouterHealthError/);
});

test('provider health errors redact credentials while ordinary probe diagnostics remain readable', () => {
  const secrets = [
    'Provider probe failed: api_key=INLINE_ROUTER_KEY',
    'OpenAI health probe failed: Bearer INLINE_ROUTER_BEARER',
    'Provider rejected probe: authorization: Basic INLINE_ROUTER_BASIC',
    'Endpoint probe failed: https://router-user:INLINE_ROUTER_PASSWORD@example.test/health',
    'Provider session error: session_id=INLINE_ROUTER_SESSION',
    'Provider returned ghp_0123456789abcdefghijkl',
  ];
  for (const value of secrets) {
    assert.equal(redactRouterHealthError(value), REDACTED_DISPLAY_VALUE, value);
  }
  for (const value of [
    'mock probe slow',
    'Provider connection timed out.',
    'The model is temporarily unavailable.',
    'auth: required',
  ]) {
    assert.equal(redactRouterHealthError(value), value);
  }
});

test('provider health view-model records are not mutated by render-time redaction', () => {
  const health = {
    provider: 'local-provider',
    status: 'unhealthy',
    lastError: 'probe failed: api_key=INLINE_HEALTH_SOURCE_KEY',
  };
  const display = redactDisplayValue(health);
  assert.deepEqual(display, {
    provider: 'local-provider',
    status: 'unhealthy',
    lastError: REDACTED_DISPLAY_VALUE,
  });
  assert.equal(health.lastError, 'probe failed: api_key=INLINE_HEALTH_SOURCE_KEY');
});
