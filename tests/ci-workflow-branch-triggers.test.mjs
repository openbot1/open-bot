import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  isTransientInstallFailure,
  runNpmCi,
} from '../.github/scripts/npm-ci-with-transient-retry.mjs';


const workflow = readFileSync(
  new URL('../.github/workflows/ci.yml', import.meta.url),
  'utf8',
);

test('full CI push matrix is limited to main while every PR branch keeps pull_request CI', () => {
  const pushBlock = workflow.match(/^  push:\n((?:    .*\n)+)/m)?.[1] ?? '';
  const pullRequestBlock = workflow.match(/^  pull_request:\n((?:    .*\n)+)/m)?.[1] ?? '';

  assert.match(pushBlock, /branches:\s*\["main"\]/);
  assert.doesNotMatch(pushBlock, /branches:\s*\["\*\*"\]/);
  assert.match(pullRequestBlock, /branches:\s*\["\*\*"\]/);
  assert.match(workflow, /shard:\s*\[1,\s*2,\s*3,\s*4,\s*5,\s*6,\s*7,\s*8\]/);
  assert.match(workflow, /os:\s*\[ubuntu-latest,\s*windows-latest,\s*macos-latest\]/);
});

test('CI supersedes runs only within the same workflow, event and ref', () => {
  const start = workflow.indexOf('concurrency:\n');
  const end = workflow.indexOf('\non:', start);
  assert.ok(start >= 0 && end > start, 'workflow-level concurrency block must precede triggers');
  const concurrencyBlock = workflow.slice(start, end);
  assert.ok(
    concurrencyBlock.includes('group: ${{ github.workflow }}-${{ github.event_name }}-${{ github.ref }}'),
    'concurrency key must isolate workflow, event and ref',
  );
  assert.ok(concurrencyBlock.includes('cancel-in-progress: true'));
});


test('CI dependency install retries only recognized transient network failures', () => {
  assert.equal(isTransientInstallFailure('HTTPError: Response code 504 (Gateway Timeout)'), true);
  assert.equal(isTransientInstallFailure('request failed with ECONNRESET'), true);
  assert.equal(isTransientInstallFailure('getaddrinfo EAI_AGAIN registry.npmjs.org'), true);
  assert.equal(isTransientInstallFailure('npm ERR! ERESOLVE unable to resolve dependency tree'), false);
  assert.equal(isTransientInstallFailure('npm ERR! code EUSAGE'), false);
});

test('CI dependency install retries a transient Electron 5xx response then succeeds', async () => {
  const responses = [
    { code: 1, output: 'HTTPError: Response code 504 (Gateway Timeout)' },
    { code: 0, output: '' },
  ];
  let calls = 0;
  const delays = [];
  const spawnImpl = () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    const response = responses[calls++];
    queueMicrotask(() => {
      if (response.output) child.stderr.emit('data', Buffer.from(response.output));
      child.emit('close', response.code);
    });
    return child;
  };

  const code = await runNpmCi({
    spawnImpl,
    sleepImpl: async (ms) => { delays.push(ms); },
    writeStdout: () => {},
    writeStderr: () => {},
  });

  assert.equal(code, 0);
  assert.equal(calls, 2);
  assert.deepEqual(delays, [10_000]);
});

test('CI dependency install does not retry deterministic npm or package failures', async () => {
  let calls = 0;
  const delays = [];
  const spawnImpl = () => {
    calls += 1;
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    queueMicrotask(() => {
      child.stderr.emit('data', Buffer.from('npm ERR! ERESOLVE unable to resolve dependency tree'));
      child.emit('close', 1);
    });
    return child;
  };

  const code = await runNpmCi({
    spawnImpl,
    sleepImpl: async (ms) => { delays.push(ms); },
    writeStdout: () => {},
    writeStderr: () => {},
  });

  assert.equal(code, 1);
  assert.equal(calls, 1);
  assert.deepEqual(delays, []);
});

test('CI dependency install stops after the bounded transient retry budget', async () => {
  let calls = 0;
  const delays = [];
  const spawnImpl = () => {
    calls += 1;
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    queueMicrotask(() => {
      child.stderr.emit('data', Buffer.from('HTTPError: Response code 503'));
      child.emit('close', 1);
    });
    return child;
  };

  const code = await runNpmCi({
    spawnImpl,
    sleepImpl: async (ms) => { delays.push(ms); },
    writeStdout: () => {},
    writeStderr: () => {},
  });

  assert.equal(code, 1);
  assert.equal(calls, 3);
  assert.deepEqual(delays, [10_000, 20_000]);
});

test('CI workflow installs locked dependencies through the bounded retry wrapper in every job group', () => {
  assert.equal(workflow.split('node .github/scripts/npm-ci-with-transient-retry.mjs').length - 1, 2);
  assert.doesNotMatch(workflow, /run:\s*npm ci\s*$/m);
  assert.match(workflow, /shard:\s*\[1,\s*2,\s*3,\s*4,\s*5,\s*6,\s*7,\s*8\]/);
});
