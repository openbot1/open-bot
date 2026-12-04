import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
const setup = readFileSync(new URL('../.github/scripts/install-linux-test-deps.sh', import.meta.url), 'utf8');
const fullSuite = workflow.split('\n  platform:')[0];
const platform = workflow.split('\n  platform:')[1] ?? '';

test('authoritative full-suite shards run on Linux with required host tools', () => {
  assert.match(fullSuite, /os: \[ubuntu-latest\]/);
  assert.match(fullSuite, /shard: \[1, 2, 3, 4\]/);
  assert.match(fullSuite, /timeout-minutes: 355/);
  assert.match(fullSuite, /install-linux-test-deps\.sh/);
  assert.match(fullSuite, /test-shard=/);
  assert.doesNotMatch(fullSuite, /windows-latest|macos-latest/);
  assert.match(setup, /apt-get install[^\n]*xdotool[^\n]*imagemagick[^\n]*ffmpeg/);
  for (const command of ['xdotool', 'import', 'ffmpeg']) assert.ok(setup.includes('command -v ' + command));
});

test('platform smoke tests remain enabled on Ubuntu, Windows and macOS', () => {
  assert.match(platform, /os: \[ubuntu-latest, windows-latest, macos-latest\]/);
  assert.match(platform, /node --test tests\/platform\.test\.mjs/);
});
