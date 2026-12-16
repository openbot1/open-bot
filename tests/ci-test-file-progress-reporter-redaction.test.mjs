import test from 'node:test';
import assert from 'node:assert/strict';

import testRunProgressReporter from '../scripts/ci/test-file-progress-reporter.mjs';

async function* events(items) {
  yield* items;
}

import test from 'node:test';
import assert from 'node:assert/strict';

import testRunProgressReporter from '../scripts/ci/test-file-progress-reporter.mjs';

async function* events(items) {
  yield* items;
}

test('CI reporter labels execution events as tests and preserves file versus entry-file identity', async () => {
  const output = [];
  const source = events([
    { type: 'test:dequeue', data: {
      entryFile: '/workspace/open-bot/tests/example.test.mjs',
      file: '/workspace/open-bot/tests/shared/fixture.mjs',
      name: 'fixture assertion', type: 'test', line: 12, nesting: 1, testId: 4, parentId: 2,
    }},
    { type: 'test:complete', data: {
      entryFile: '/workspace/open-bot/tests/example.test.mjs',
      file: '/workspace/open-bot/tests/shared/fixture.mjs',
      name: 'fixture assertion', type: 'test', line: 12, nesting: 1, testId: 4, parentId: 2,
      details: { passed: true, duration_ms: 42 },
    }},
  ]);

  for await (const line of testRunProgressReporter(source)) output.push(line);

  assert.equal(output.length, 2);
  assert.match(output[0], /^\[test-start\] /);
  assert.match(output[1], /^\[test-complete\] /);
  assert.doesNotMatch(output[0], /^\[test-file-start\]/);
  assert.doesNotMatch(output[1], /^\[test-file-complete\]/);
  const started = JSON.parse(output[0].replace(/^\[test-start\] /, ''));
  const completed = JSON.parse(output[1].replace(/^\[test-complete\] /, ''));
  assert.equal(started.entryFile, '/workspace/open-bot/tests/example.test.mjs');
  assert.equal(started.file, '/workspace/open-bot/tests/shared/fixture.mjs');
  assert.equal(started.name, 'fixture assertion');
  assert.equal(started.type, 'test');
  assert.equal(started.nesting, 1);
  assert.equal(started.testId, 4);
  assert.equal(started.parentId, 2);
  assert.equal(completed.entryFile, started.entryFile);
  assert.equal(completed.file, started.file);
  assert.equal(completed.testId, started.testId);
  assert.equal(completed.passed, true);
  assert.equal(completed.duration_ms, 42);
  assert.equal(typeof started.at, 'string');
});

test('CI reporter separates per-file and cumulative run summaries', async () => {
  const output = [];
  const source = events([
    { type: 'test:summary', data: {
      file: '/workspace/open-bot/tests/example.test.mjs', duration_ms: 120,
      counts: { tests: 3, passed: 3, failed: 0, cancelled: 0, skipped: 0, todo: 0, suites: 0, topLevel: 3 },
      success: true,
    }},
    { type: 'test:summary', data: {
      file: undefined, duration_ms: 1200,
      counts: { tests: 9, passed: 8, failed: 1, cancelled: 0, skipped: 0, todo: 0, suites: 0, topLevel: 3 },
      success: false,
    }},
  ]);

  for await (const line of testRunProgressReporter(source)) output.push(line);

  assert.equal(output.length, 2);
  assert.match(output[0], /^\[test-file-summary\] /);
  assert.match(output[1], /^\[test-run-summary\] /);
  const fileSummary = JSON.parse(output[0].replace(/^\[test-file-summary\] /, ''));
  const runSummary = JSON.parse(output[1].replace(/^\[test-run-summary\] /, ''));
  assert.equal(fileSummary.file, '/workspace/open-bot/tests/example.test.mjs');
  assert.equal(fileSummary.success, true);
  assert.equal(runSummary.file, null);
  assert.equal(runSummary.counts.tests, 9);
  assert.equal(runSummary.success, false);
});

test('CI reporter labels SIGINT interruption separately from timeout or test completion', async () => {
  const output = [];
  const source = events([{
    type: 'test:interrupted',
    data: { tests: [{ file: 'tests/stalled.test.mjs', name: 'stalled assertion', line: 7, nesting: 0 }] },
  }]);

  for await (const line of testRunProgressReporter(source)) output.push(line);

  assert.equal(output.length, 1);
  assert.match(output[0], /^\[test-interrupted\] /);
  assert.doesNotMatch(output[0], /test-file-interrupted/);
  const interrupted = JSON.parse(output[0].replace(/^\[test-interrupted\] /, ''));
  assert.equal(interrupted.tests[0].file, 'tests/stalled.test.mjs');
  assert.equal(interrupted.tests[0].name, 'stalled assertion');
});

test('CI test-file reporter emits bounded redacted failure details without stacks', async () => {
  const output = [];
  const source = events([
    {
      type: 'test:complete',
      data: {
        file: '/workspace/open-bot/tests/failing.test.mjs',
        name: 'failing.test.mjs',
        line: 24,
        testId: 9,
        details: {
          passed: false,
          duration_ms: 12,
          error: {
            name: 'Error',
            code: 'ERR_TEST_FAILURE',
            failureType: 'testCodeFailure',
            message: 'test worker wrapped an assertion failure',
            cause: {
              name: 'AssertionError',
              code: 'ERR_ASSERTION',
              message: 'expected Authorization: Bearer INLINE_BEARER_SECRET api_key=INLINE_API_KEY password="two word secret" token=INLINE_TOKEN sk-ant-abcdefghijklmnopqrstuvwxyz1234 hf_abcdefghijklmnopqrstuvwxyz1234567890 xoxb-1234567890-abcdefghij AKIAABCDEFGHIJKLMNOP ghp_abcdefghijklmnopqrstuvwxyz1234567890 AWS_SECRET_ACCESS_KEY=AWS_SECRET_MATERIAL_123456 AWS_ACCESS_KEY_ID=INLINE_AWS_ACCESS_KEY_ID AWS_SESSION_TOKEN=INLINE_AWS_SESSION_TOKEN AWS_SECURITY_TOKEN=INLINE_AWS_SECURITY_TOKEN -----BEGIN PRIVATE KEY-----PRIVATE_MATERIAL-----END PRIVATE KEY----- at https://alice:URL_PASSWORD@mcp.example/private',
              stack: 'must not be logged: /workspace/open-bot/tests/failing.test.mjs:24',
            },
          },
        },
      },
    },
  ]);

  for await (const line of testRunProgressReporter(source)) output.push(line);

  assert.equal(output.length, 1);
  const completed = JSON.parse(output[0].replace(/^\[test-complete\] /, ''));
  assert.equal(completed.passed, false);
  assert.equal(completed.failure.name, 'AssertionError', 'report the wrapped test's actual failure, not only ERR_TEST_FAILURE');
  assert.equal(completed.failure.code, 'ERR_ASSERTION');
  assert.equal(completed.failure.failureType, 'testCodeFailure');
  assert.ok(completed.failure.message.includes('Bearer [REDACTED]'));
  assert.ok(completed.failure.message.includes('api_key=[REDACTED]'));
  assert.ok(completed.failure.message.includes('password=[REDACTED]'));
  assert.ok(completed.failure.message.includes('token=[REDACTED]'));
  assert.ok(completed.failure.message.includes('AWS_SECRET_ACCESS_KEY=[REDACTED]'));
  assert.ok(completed.failure.message.includes('AWS_ACCESS_KEY_ID=[REDACTED]'));
  assert.ok(completed.failure.message.includes('AWS_SESSION_TOKEN=[REDACTED]'));
  assert.ok(completed.failure.message.includes('AWS_SECURITY_TOKEN=[REDACTED]'));
  assert.ok(completed.failure.message.includes('[REDACTED TOKEN]'));
  assert.ok(completed.failure.message.includes('[REDACTED PRIVATE KEY]'));
  assert.ok(completed.failure.message.includes('https://[REDACTED]@mcp.example/private'));
  for (const secret of [
    'INLINE_BEARER_SECRET', 'INLINE_API_KEY', 'INLINE_TOKEN',
    'sk-ant-abcdefghijklmnopqrstuvwxyz1234', 'hf_abcdefghijklmnopqrstuvwxyz1234567890',
    'xoxb-1234567890-abcdefghij', 'AKIAABCDEFGHIJKLMNOP',
    'ghp_abcdefghijklmnopqrstuvwxyz1234567890',
    'npm_abcdefghijklmnopqrstuvwxyz1234567890',
    'glpat-abcdefghijklmnopqrstuvwxyz1234567890',
    'dop_v1_abcdefghijklmnopqrstuvwxyz1234567890',
    'eyJabcdefgh12345678.abcdefgh12345678.abcdefgh12345678',
    'npm_abcdefghijklmnopqrstuvwxyz1234567890',
    'glpat-abcdefghijklmnopqrstuvwxyz1234567890',
    'dop_v1_abcdefghijklmnopqrstuvwxyz1234567890',
    'eyJabcdefgh12345678.abcdefgh12345678.abcdefgh12345678',
    'AWS_SECRET_MATERIAL_123456', 'INLINE_AWS_ACCESS_KEY_ID',
    'INLINE_AWS_SESSION_TOKEN', 'INLINE_AWS_SECURITY_TOKEN',
    'PRIVATE_MATERIAL', 'URL_PASSWORD',
  ]) {
    assert.ok(!JSON.stringify(completed).includes(secret), `diagnostic output leaked ${secret}`);
  }
  assert.ok(!JSON.stringify(completed).includes('must not be logged'));
  assert.ok(completed.failure.message.length <= 2000);
});

test('CI test-file reporter redacts error metadata fields as well as the message', async () => {
  const output = [];
  const source = events([{
    type: 'test:complete',
    data: {
      details: {
        passed: false,
        error: {
          failureType: 'AWS_ACCESS_KEY_ID=INLINE_FAILURE_TYPE_SECRET',
          cause: {
            name: 'AWS_SECRET_ACCESS_KEY=INLINE_NAME_SECRET',
            code: 'AWS_SESSION_TOKEN=INLINE_CODE_SECRET',
            message: 'safe root cause',
          },
        },
      },
    },
  }]);

  for await (const line of testRunProgressReporter(source)) output.push(line);
  const completed = JSON.parse(output[0].replace(/^\[test-complete\] /, ''));

  assert.equal(completed.failure.name, 'AWS_SECRET_ACCESS_KEY=[REDACTED]');
  assert.equal(completed.failure.code, 'AWS_SESSION_TOKEN=[REDACTED]');
  assert.equal(completed.failure.failureType, 'AWS_ACCESS_KEY_ID=[REDACTED]');
  const serialized = JSON.stringify(completed);
  for (const secret of ['INLINE_NAME_SECRET', 'INLINE_CODE_SECRET', 'INLINE_FAILURE_TYPE_SECRET']) {
    assert.ok(!serialized.includes(secret), `diagnostic metadata leaked ${secret}`);
  }
});

test('CI test-file reporter marks failure diagnostics unavailable when no error payload exists', async () => {
  const output = [];
  const source = events([
    {
      type: 'test:complete',
      data: {
        file: 'tests/no-detail.test.mjs',
        name: 'no-detail.test.mjs',
        line: 1,
        testId: 11,
        details: { passed: false, duration_ms: 3 },
      },
    },
  ]);

  for await (const line of testRunProgressReporter(source)) output.push(line);
  const completed = JSON.parse(output[0].replace(/^\[test-complete\] /, ''));
  assert.deepEqual(completed.failure, { diagnosticUnavailable: true });
});
