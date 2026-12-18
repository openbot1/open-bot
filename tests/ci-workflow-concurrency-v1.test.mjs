import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n');
const lines = workflow.split('\n');

test('CI supersedes only older runs for the same workflow, event and ref', () => {
  const nameIndex = lines.indexOf('name: CI');
  const concurrencyIndex = lines.indexOf('concurrency:');
  const onIndex = lines.indexOf('on:');

  assert.ok(nameIndex >= 0, 'workflow must keep its stable CI name');
  assert.ok(concurrencyIndex > nameIndex, 'concurrency must be workflow-level, after the name');
  assert.ok(onIndex > concurrencyIndex, 'concurrency must be declared before workflow triggers');

  const concurrency = lines.slice(concurrencyIndex, onIndex).join('\n');
  assert.match(
    concurrency,
    /^concurrency:\n  group: \$\{\{ github\.workflow \}\}-\$\{\{ github\.event_name \}\}-\$\{\{ github\.ref \}\}\n  cancel-in-progress: true\s*$/m,
  );
  assert.ok(concurrency.includes('github.event_name'), 'push and pull_request runs must use separate groups');
  assert.ok(concurrency.includes('github.ref'), 'different branches and PR refs must not cancel one another');
});

test('CI retains both push and pull-request validation triggers', () => {
  const onIndex = lines.indexOf('on:');
  const jobsIndex = lines.indexOf('jobs:');
  assert.ok(onIndex >= 0 && jobsIndex > onIndex, 'workflow triggers must remain present');
  const triggers = lines.slice(onIndex, jobsIndex).join('\n');

  assert.match(triggers, /^on:\n(?:  #.*\n)*  push:\n    branches: \[\"main\"\]\n/m, 'push CI remains enabled on main');
  assert.match(triggers, /^  pull_request:\n    branches: \[\"\*\*\"\]\n/m, 'PR CI validates branches regardless of source ref');
});


test('Linux full-suite is pinned while the platform smoke matrix stays cross-platform', () => {
  const buildTestIndex = lines.indexOf('  build-test:');
  const platformIndex = lines.indexOf('  platform:');
  assert.ok(buildTestIndex >= 0 && platformIndex > buildTestIndex, 'both CI jobs must remain present');
  const buildTest = lines.slice(buildTestIndex, platformIndex).join('\n');
  const platform = lines.slice(platformIndex).join('\n');

  assert.ok(buildTest.includes('name: build + typecheck + test (ubuntu-24.04, shard ${{ matrix.shard }}/8)'));
  assert.ok(buildTest.includes('runs-on: ubuntu-24.04'));
  assert.ok(platform.includes('os: [ubuntu-latest, windows-latest, macos-latest]'));
});


test('the browser SSRF Chromium boundary remains enabled alongside queue controls', () => {
  const browserIndex = lines.indexOf('  browser-ssrf:');
  const platformIndex = lines.indexOf('  platform:');
  assert.ok(browserIndex > platformIndex, 'browser SSRF job must remain after the cross-platform smoke job');
  const browser = lines.slice(browserIndex).join('\\n');
  assert.ok(browser.includes('runs-on: ubuntu-24.04'), 'Chromium boundary must use the validated Ubuntu 24.04 runner');
  assert.ok(browser.includes('run: npx playwright install --with-deps chromium'), 'Chromium dependencies must be installed');
  assert.ok(browser.includes('run: node --test scripts/ci/browser-ssrf-chromium.mjs'), 'real Chromium egress harness must remain wired into CI');
});
