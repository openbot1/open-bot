import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
const setup = readFileSync(new URL('../.github/scripts/install-linux-test-deps.sh', import.meta.url), 'utf8');
const generate = readFileSync(new URL('../.github/scripts/generate-office-test-fixtures.sh', import.meta.url), 'utf8');
const fullSuite = workflow.split('\n  platform:')[0];
const platform = workflow.split('\n  platform:')[1] ?? '';
const normalizedFullSuite = fullSuite.replace(/\s+/g, ' ');

test('authoritative full suite uses eight Linux-only file shards with a 330-minute cap', () => {
  assert.match(fullSuite, /runs-on: ubuntu-latest/);
  assert.match(fullSuite, /shard: \[1, 2, 3, 4, 5, 6, 7, 8\]/);
  assert.match(fullSuite, /timeout-minutes: 330/);
  assert.match(fullSuite, /fail-fast: false/);
  assert.doesNotMatch(fullSuite, /windows-latest|macos-latest/);
  assert.match(normalizedFullSuite, /xvfb-run -a npm test -- --test-shard=\$\{\{ matrix\.shard \}\}\/8/);
});

test('Linux full-suite command keeps spec output and adds file-level progress diagnostics', () => {
  assert.ok(normalizedFullSuite.includes('--test-reporter=spec'));
  assert.ok(normalizedFullSuite.includes('--test-reporter=./scripts/ci/test-file-progress-reporter.mjs'));
  assert.ok(normalizedFullSuite.includes('--test-reporter-destination=stdout'));
  assert.ok(normalizedFullSuite.includes('--test-reporter-destination=stderr'));
  assert.match(fullSuite, /install-linux-test-deps\.sh/);
  assert.match(fullSuite, /generate-office-test-fixtures\.sh/);
  assert.ok(setup.includes('libreoffice-writer'));
  assert.ok(setup.includes('bubblewrap'));
  assert.match(setup, /command -v bwrap/);
  assert.ok(setup.includes('packages.microsoft.com'));
  assert.match(setup, /trap restore_apt_sources EXIT/);
  assert.ok(setup.includes('restore_apt_sources()'));
  assert.ok(setup.includes('sudo mv "${backup_source_paths[$index]}" "${disabled_source_paths[$index]}"'));
  assert.ok(generate.includes('tests/fixtures/gen-office-v087.py'));
});

test('platform smoke tests remain enabled on Ubuntu, Windows and macOS', () => {
  assert.match(platform, /os: \[ubuntu-latest, windows-latest, macos-latest\]/);
  assert.match(platform, /node --test tests\/platform\.test\.mjs/);
});
