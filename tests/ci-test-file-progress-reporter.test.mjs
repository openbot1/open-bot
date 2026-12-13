import test from 'node:test';
import assert from 'node:assert/strict';

import testFileProgressReporter from '../scripts/ci/test-file-progress-reporter.mjs';

async function* events(items) {
  yield* items;
}

test('CI test-file reporter emits start and completion records with file metadata', async () => {
  const output = [];
  const source = events([
    {
      type: 'test:dequeue',
      data: {
        file: '/workspace/open-bot/tests/example.test.mjs',
        name: 'example.test.mjs',
        line: 12,
        testId: 4,
      },
    },
    {
      type: 'test:complete',
      data: {
        file: '/workspace/open-bot/tests/example.test.mjs',
        name: 'example.test.mjs',
        line: 12,
        testId: 4,
        details: { passed: true, duration_ms: 42 },
      },
    },
  ]);

  for await (const line of testFileProgressReporter(source)) output.push(line);

  assert.equal(output.length, 2);
  assert.match(output[0], /^\[test-file-start\] /);
  assert.match(output[1], /^\[test-file-complete\] /);

  const started = JSON.parse(output[0].replace(/^\[test-file-start\] /, ''));
  const completed = JSON.parse(output[1].replace(/^\[test-file-complete\] /, ''));

  assert.equal(started.file, '/workspace/open-bot/tests/example.test.mjs');
  assert.equal(started.name, 'example.test.mjs');
  assert.equal(started.line, 12);
  assert.equal(started.testId, 4);
  assert.equal(typeof started.at, 'string');

  assert.equal(completed.file, started.file);
  assert.equal(completed.testId, started.testId);
  assert.equal(completed.passed, true);
  assert.equal(completed.duration_ms, 42);
  assert.equal(typeof completed.at, 'string');
});

test('CI test-file reporter emits interruption and run summary records', async () => {
  const output = [];
  const source = events([
    {
      type: 'test:interrupted',
      data: {
        tests: [{ file: 'tests/stalled.test.mjs', name: 'stalled.test.mjs', line: 7 }],
      },
    },
    {
      type: 'test:summary',
      data: {
        file: undefined,
        duration_ms: 1200,
        counts: { tests: 3, passed: 2, failed: 1, cancelled: 0, skipped: 0, todo: 0, suites: 0, topLevel: 3 },
        success: false,
      },
    },
  ]);

  for await (const line of testFileProgressReporter(source)) output.push(line);

  assert.equal(output.length, 2);
  assert.match(output[0], /^\[test-file-interrupted\] /);
  assert.match(output[1], /^\[test-file-summary\] /);

  const interrupted = JSON.parse(output[0].replace(/^\[test-file-interrupted\] /, ''));
  const summary = JSON.parse(output[1].replace(/^\[test-file-summary\] /, ''));

  assert.equal(interrupted.file, 'tests/stalled.test.mjs');
  assert.equal(interrupted.line, 7);
  assert.equal(summary.duration_ms, 1200);
  assert.equal(summary.success, false);
  assert.equal(summary.counts.tests, 3);
});


test('CI test-file reporter emits failure details immediately and redacts credentials', async () => {
  const output = [];
  const secret = 'ghp_abcdefghijklmnopqrstuvwxyz1234567890';
  const error = new Error(
    `request failed: Bearer bearer-secret password='two word secret' api_key=inline-key-secret ${secret} https://alice:url-secret@example.test/path`,
  );
  const source = events([
    {
      type: 'test:complete',
      data: {
        file: '/workspace/open-bot/tests/failing.test.mjs',
        name: 'failing.test.mjs',
        line: 88,
        testId: 17,
        details: { passed: false, duration_ms: 9, error },
      },
    },
  ]);

  for await (const line of testFileProgressReporter(source)) output.push(line);

  assert.equal(output.length, 2);
  assert.match(output[0], /^\\[test-failure\\] /);
  assert.match(output[1], /^\\[test-file-complete\\] /);

  const failure = JSON.parse(output[0].replace(/^\\[test-failure\\] /, ''));
  assert.equal(failure.file, '/workspace/open-bot/tests/failing.test.mjs');
  assert.equal(failure.line, 88);
  assert.equal(failure.testId, 17);
  assert.equal(failure.duration_ms, 9);
  assert.equal(failure.error.name, 'Error');
  assert.match(failure.error.message, /Bearer \\[REDACTED\\]/);
  assert.match(failure.error.message, /password=\\[REDACTED\\]/);
  assert.match(failure.error.message, /api_key=\\[REDACTED\\]/);
  assert.match(failure.error.message, /\\[TOKEN_REDACTED\\]/);
  assert.match(failure.error.message, /\\[URL_CREDENTIALS_REDACTED\\]/);
  assert.doesNotMatch(output.join(''), new RegExp(secret));
  assert.doesNotMatch(output.join(''), /bearer-secret|two word secret|inline-key-secret|url-secret/);
});
