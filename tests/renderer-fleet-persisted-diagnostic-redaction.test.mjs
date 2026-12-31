import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/fleetPersistedDiagnosticRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const { REDACTED_DISPLAY_VALUE, redactDisplayValue, redactFleetPersistedDiagnostic } = await import(helperUrl);
const v19 = readFileSync(new URL('../apps/desktop/src/renderer/components/FleetV19JobQueuePanel.tsx', import.meta.url), 'utf8');
const v20 = readFileSync(new URL('../apps/desktop/src/renderer/components/FleetV20HookPanel.tsx', import.meta.url), 'utf8');

test('all three persisted Fleet v19/v20 diagnostics are redacted at the render boundary', () => {
  for (const source of [v19, v20]) {
    assert.ok(source.includes("import { redactFleetPersistedDiagnostic } from './fleetPersistedDiagnosticRedaction';"));
    assert.doesNotMatch(source, /\{(?:j|r)\.lastError\}/);
    assert.doesNotMatch(source, /window\.openBot\.[^\n]*redactFleetPersistedDiagnostic/);
  }
  assert.equal((v19.match(/redactFleetPersistedDiagnostic\(j\.lastError\)/g) ?? []).length, 2);
  assert.equal((v20.match(/redactFleetPersistedDiagnostic\(r\.lastError\)/g) ?? []).length, 1);
});

test('persisted Fleet diagnostics mask credentials but preserve useful ordinary messages', () => {
  const secrets = [
    'Job failed: api_key=INLINE_QUEUE_KEY',
    'Worker failed: Bearer INLINE_WORKER_BEARER',
    'Hook rejected: authorization: Basic INLINE_HOOK_BASIC',
    'Fleet execution failed: https://worker-user:INLINE_WORKER_PASSWORD@example.test/execute',
    'Webhook delivery failed: session_id=INLINE_HOOK_SESSION',
    'Agent response failed ghp_0123456789abcdefghijkl',
  ];
  for (const value of secrets) {
    assert.equal(redactFleetPersistedDiagnostic(value), REDACTED_DISPLAY_VALUE, value);
  }
  for (const value of [
    'model server timeout',
    'disk full',
    'The queue is currently empty.',
    'Hook returned a non-retryable response.',
    'auth: required',
  ]) {
    assert.equal(redactFleetPersistedDiagnostic(value), value);
  }
});

test('render-time Fleet redaction does not mutate the persisted job or hook records', () => {
  const job = { jobId: 'job-local', lastError: 'api_key=INLINE_JOB_SOURCE_KEY' };
  const hook = { id: 'hook-local', lastError: 'Bearer INLINE_HOOK_SOURCE_TOKEN' };
  assert.equal(redactFleetPersistedDiagnostic(job.lastError), REDACTED_DISPLAY_VALUE);
  assert.equal(redactFleetPersistedDiagnostic(hook.lastError), REDACTED_DISPLAY_VALUE);
  assert.equal(job.lastError, 'api_key=INLINE_JOB_SOURCE_KEY');
  assert.equal(hook.lastError, 'Bearer INLINE_HOOK_SOURCE_TOKEN');
  const display = redactDisplayValue({ job, hook });
  assert.deepEqual(display, {
    job: { jobId: 'job-local', lastError: REDACTED_DISPLAY_VALUE },
    hook: { id: 'hook-local', lastError: REDACTED_DISPLAY_VALUE },
  });
  assert.equal(job.lastError, 'api_key=INLINE_JOB_SOURCE_KEY');
  assert.equal(hook.lastError, 'Bearer INLINE_HOOK_SOURCE_TOKEN');
});
