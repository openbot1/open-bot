import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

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
