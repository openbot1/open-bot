import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const testing = readFileSync(new URL('../docs/TESTING.md', import.meta.url), 'utf8');

test('README and TESTING identify the current remote snapshot and local evidence separately', () => {
  for (const document of [readme, testing]) {
    assert.ok(document.includes('75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc'));
    assert.ok(document.includes('5ee33a1c'));
    assert.ok(document.includes('13,153 total'));
    assert.ok(document.includes('13,150'));
    assert.ok(document.includes('3 skipped'));
  }
});

test('Windows CRLF remediation is documented without claiming landing', () => {
  assert.ok(readme.includes('CRLF'));
  assert.ok(readme.includes('PR #79'));
  assert.ok(readme.includes('PR #80'));
  assert.ok(readme.includes('PR #81'));
  assert.ok(testing.includes('strict whole-file comparison'));
  assert.ok(testing.includes('line-ending mismatch'));
  assert.ok(testing.includes('still Draft/HOLD'));
});

test('CI documentation distinguishes platform jobs from full build/test matrices', () => {
  assert.ok(testing.includes('46412294026'));
  assert.ok(testing.includes('46425781390'));
  assert.ok(testing.includes('build + typecheck + test (windows-latest)'));
  assert.ok(testing.includes('CANCELLED'));
  assert.ok(testing.includes('Both Windows build/test jobs are now CANCELLED'));
  assert.ok(testing.includes('platform tests (macos-latest)'));
  assert.ok(testing.includes('neither PR has a fully green'));
  assert.ok(testing.includes('QUEUED'));
});

test('release gate remains HOLD while Drift-26 and artifact prerequisites are missing', () => {
  assert.ok(readme.includes('S7 Drift-26'));
  assert.ok(readme.includes('Release remains HOLD'));
  assert.ok(testing.includes('actual missing binary bytes'));
  assert.ok(testing.includes('S10-A signing/notarization remains blocked'));
});
