import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(
  new URL('../.github/workflows/ci.yml', import.meta.url),
  'utf8',
);

test('CI workflow grants only read-only repository contents permission', () => {
  const matches = [...workflow.matchAll(/^permissions:\n((?:  [^\n]+\n)+)/gm)];
  assert.equal(matches.length, 1, 'one explicit workflow-level permissions block');
  const entries = matches[0][1]
    .trim()
    .split('\n')
    .map((line) => line.trim());
  assert.deepEqual(entries, ['contents: read']);
  assert.doesNotMatch(matches[0][1], /write|id-token/i);
});

test('every CI checkout avoids persisting the GitHub token in local git configuration', () => {
  const checkoutCount = (workflow.match(/uses: actions\/checkout@/g) ?? []).length;
  assert.equal(checkoutCount, 2, 'build-test and platform jobs each check out the source');

  const checkoutBlocks = workflow
    .split('- name: Checkout')
    .slice(1)
    .map((segment) => segment.split('\n\n')[0]);
  assert.equal(checkoutBlocks.length, 2);
  for (const block of checkoutBlocks) {
    assert.match(block, /uses: actions\/checkout@/);
    assert.match(block, /persist-credentials:\s*false/);
    assert.doesNotMatch(block, /persist-credentials:\s*true/);
  }
});
