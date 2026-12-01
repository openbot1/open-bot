import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');

test('full CI suite uses all four native Node test shards on every OS', () => {
  assert.match(workflow, /os: \[ubuntu-latest, windows-latest, macos-latest\]/);
  assert.match(workflow, /shard: \[1, 2, 3, 4\]/);
  assert.match(workflow, /xvfb-run -a npm test -- --test-shard=\$\{\{ matrix\.shard \}\}\/4/);
  assert.match(workflow, /run: npm test -- --test-shard=\$\{\{ matrix\.shard \}\}\/4/);
});

test('full-suite jobs have an explicit timeout and retain every shard result', () => {
  assert.match(workflow, /timeout-minutes: 330/);
  assert.match(workflow, /fail-fast: false/);
});

test('the fast platform smoke suite remains a separate unsharded job', () => {
  assert.match(workflow, /name: platform tests \(\$\{\{ matrix\.os \}\}\)/);
  assert.match(workflow, /run: node --test tests\/platform\.test\.mjs/);
});
