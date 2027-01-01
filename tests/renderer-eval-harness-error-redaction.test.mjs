import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/evalHarnessErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const { REDACTED_DISPLAY_VALUE, redactDisplayValue, redactEvalHarnessErrorMessage } = await import(helperUrl);
const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/EvalHarnessView.tsx', import.meta.url),
  'utf8',
);

test('all four Eval Harness load/create/run failures use canonical display-only redaction', () => {
  assert.ok(source.includes("import { redactEvalHarnessErrorMessage } from './evalHarnessErrorRedaction';"));
  assert.equal((source.match(/setError\(redactEvalHarnessErrorMessage\(err, t\('evalHarness\./g) ?? []).length, 4);
  assert.doesNotMatch(source, /\(err as Error\)\.message/);
  assert.doesNotMatch(source, /window\.openBot\.[^\n]*redactEvalHarnessErrorMessage/);
});

test('Eval Harness errors use a persistent atomic assertive alert region', () => {
  const alertStart = source.indexOf('<p className="error" style={{ color: \'#c00\' }} role="alert" aria-live="assertive" aria-atomic="true">');
  const alertEnd = source.indexOf('</p>', alertStart);
  assert.ok(alertStart >= 0 && alertEnd > alertStart, 'assertive alert node is mounted in the rendered component');
  const alertRegion = source.slice(alertStart, alertEnd);
  assert.match(alertRegion, /role="alert"/);
  assert.match(alertRegion, /aria-live="assertive"/);
  assert.match(alertRegion, /aria-atomic="true"/);
  assert.match(alertRegion, /\{error \?\? ''\}/, 'the mounted region remains empty when there is no error and receives error text when present');
  assert.equal((source.match(/role="alert"/g) ?? []).length, 1, 'errors use one assertive live region');
});

test('evaluation errors redact provider credentials while ordinary diagnostics remain readable', () => {
  const fallback = 'Evaluation operation failed.';
  const secrets = [
    'Suite load failed: api_key=INLINE_EVAL_API_KEY',
    'Case creation failed: Bearer INLINE_EVAL_BEARER',
    'Recorded-run score failed: authorization: Basic INLINE_EVAL_BASIC',
    'Suite execution failed: https://eval-user:INLINE_EVAL_PASSWORD@example.test/score',
    'Evaluation provider failed: session_id=INLINE_EVAL_SESSION',
    'Recorded run failed ghp_0123456789abcdefghijkl',
  ];
  for (const message of secrets) {
    assert.equal(redactEvalHarnessErrorMessage(new Error(message), fallback), REDACTED_DISPLAY_VALUE, message);
    assert.equal(redactEvalHarnessErrorMessage(message, fallback), REDACTED_DISPLAY_VALUE, message);
  }
  for (const message of [
    'The selected run has no recorded transcript.',
    'The suite has no cases.',
    'A required file was not changed.',
    'auth: required',
  ]) {
    assert.equal(redactEvalHarnessErrorMessage(new Error(message), fallback), message);
    assert.equal(redactEvalHarnessErrorMessage(message, fallback), message);
  }
});

test('unknown failures fall back and evaluation input data is never mutated', () => {
  const fallback = 'Không thể chạy đánh giá.';
  assert.equal(redactEvalHarnessErrorMessage({ message: 'token=INLINE_UNKNOWN' }, fallback), fallback);
  assert.equal(redactEvalHarnessErrorMessage(null, fallback), fallback);
  const recordedRun = { runId: 'local-run', output: 'api_key=INLINE_RECORDED_OUTPUT' };
  const display = redactDisplayValue(recordedRun);
  assert.deepEqual(display, { runId: 'local-run', output: REDACTED_DISPLAY_VALUE });
  assert.equal(recordedRun.output, 'api_key=INLINE_RECORDED_OUTPUT');
  assert.ok(source.includes("callOpenBot<EvalSuiteView[]>('evals:list', 'listEvalSuites')"));
  assert.ok(source.includes("callOpenBot<EvalSuiteView>('evals:create-suite', 'createEvalSuite'"));
  assert.ok(source.includes("callOpenBot<import('../types').EvalCaseView>('evals:add-case', 'addEvalCase'"));
  assert.ok(source.includes("callOpenBot<EvalSuiteReportView>('evals:run-suite', 'runEvalSuite'"));
});
