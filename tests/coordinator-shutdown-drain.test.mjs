import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';

import {
  waitForCoordinatorShutdownCleanup,
} from '../packages/core/dist/coordinator/coordinator.js';

test('coordinator shutdown drain waits for async cleanup to settle', async () => {
  let completed = false;
  await waitForCoordinatorShutdownCleanup(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    completed = true;
  }, 100);
  assert.equal(completed, true);
});

test('coordinator shutdown drain surfaces cleanup failures', async () => {
  await assert.rejects(
    waitForCoordinatorShutdownCleanup(async () => {
      throw new Error('remote session DELETE was not confirmed');
    }, 100),
    /remote session DELETE was not confirmed/,
  );
});

test('coordinator shutdown drain has a bounded deadline', async () => {
  await assert.rejects(
    waitForCoordinatorShutdownCleanup(() => new Promise(() => undefined), 10),
    /Coordinator shutdown cleanup exceeded its deadline after 10 ms/,
  );
});

test('stdio shutdown awaits the drain before exiting and reports unconfirmed cleanup', () => {
  const source = fs.readFileSync(
    new URL('../packages/core/src/coordinator/coordinator.ts', import.meta.url),
    'utf8',
  );
  assert.ok(
    source.includes('waitForCoordinatorShutdownCleanup(() => coordinator.shutdownAndWait())'),
    'stdio shutdown must await the cleanup completion barrier',
  );
  assert.ok(
    source.includes('resource revocation is unconfirmed'),
    'failed or timed-out cleanup must emit an explicit diagnostic',
  );
  assert.ok(
    source.includes('process.exit(1)'),
    'failed or timed-out cleanup must not be reported as a clean exit',
  );
  assert.ok(
    source.includes('cleanupTasks.push(this.composioManager.close())'),
    'Composio revoke failures must reach the shutdown barrier',
  );
  assert.ok(
    source.includes('Promise.allSettled(cleanupTasks)'),
    'shutdown must drain every cleanup task before reporting failure',
  );

  const clientSource = fs.readFileSync(
    new URL('../packages/core/src/coordinator/client.ts', import.meta.url),
    'utf8',
  );
  assert.ok(clientSource.includes('const DISPOSE_EXIT_TIMEOUT_MS = 15_000;'));
  assert.ok(clientSource.includes('DISPOSE_EXIT_TIMEOUT_MS)),'));
});

test('Composio-facing CLI and harness teardown await the coordinator cleanup barrier', () => {
  const read = (relativePath) => fs.readFileSync(
    new URL(relativePath, import.meta.url),
    'utf8',
  );
  const boundedDrain = 'await waitForCoordinatorShutdownCleanup(() => coordinator.shutdownAndWait(), 10_000);';
  const required = [
    ['../apps/cli/src/cli.ts', boundedDrain],
    ['../scripts/composio-live-v072/live.mjs', boundedDrain],
    ['composio-v058.test.mjs', boundedDrain],
    ['composio-live-harness-v059.test.mjs', boundedDrain],
    ['composio-seed-v059.test.mjs', boundedDrain],
    ['composio-userid-v088b.test.mjs', boundedDrain],
    ['composio-connection-status-v089.test.mjs', boundedDrain],
  ];
  for (const [path, expected] of required) {
    assert.ok(read(path).includes(expected), `${path} must await async coordinator resource cleanup`);
  }
});
