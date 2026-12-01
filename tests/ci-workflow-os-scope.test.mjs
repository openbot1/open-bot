import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
const buildTest = workflow.split('\n  platform:')[0];
const platform = workflow.split('\n  platform:')[1] ?? '';

test('full-suite shards run on Linux only while the suite has POSIX/X11 assumptions', () => {
  assert.match(buildTest, /os: \[ubuntu-latest\]/);
  assert.match(buildTest, /shard: \[1, 2, 3, 4\]/);
  assert.match(buildTest, /xvfb-run -a npm test -- --test-shard=\$\{\{ matrix\.shard \}\}\/4/);
  assert.doesNotMatch(buildTest, /windows-latest|macos-latest/);
});

test('platform smoke tests remain enabled on Ubuntu, Windows, and macOS', () => {
  assert.match(platform, /os: \[ubuntu-latest, windows-latest, macos-latest\]/);
  assert.match(platform, /node --test tests\/platform\.test\.mjs/);
});
