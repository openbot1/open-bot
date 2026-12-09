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
