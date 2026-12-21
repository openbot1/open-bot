/**
 * CI must detect committed version-metadata drift before build hooks can
 * run version:sync and silently repair the working tree.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const CI = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');

function jobSection(name, nextName) {
  const start = CI.indexOf(`  ${name}:\n`);
  assert.ok(start >= 0, `CI must define the ${name} job`);
  const end = nextName ? CI.indexOf(`  ${nextName}:\n`, start + 1) : CI.length;
  assert.ok(!nextName || end > start, `CI must define ${nextName} after ${name}`);
  return CI.slice(start, end < 0 ? CI.length : end);
}

test('the build-and-test matrix checks version mirrors before build can auto-sync them', () => {
  const job = jobSection('build-test', 'platform');
  const check = job.indexOf('run: npm run version:check');
  const build = job.indexOf('run: npm run build');
  assert.ok(check >= 0, 'build-test job must run version:check');
  assert.ok(build > check, 'version:check must run before build');
});

test('the platform-test matrix checks version mirrors before build can auto-sync them', () => {
  const job = jobSection('platform');
  const check = job.indexOf('run: npm run version:check');
  const build = job.indexOf('run: npm run build');
  assert.ok(check >= 0, 'platform job must run version:check');
  assert.ok(build > check, 'version:check must run before build');
});


test('the browser SSRF job checks version mirrors before its build and Chromium install', () => {
  const job = jobSection('browser-ssrf');
  const install = job.indexOf('run: npm ci');
  const check = job.indexOf('run: npm run version:check');
  const chromium = job.indexOf('run: npx playwright install --with-deps chromium');
  const build = job.indexOf('run: npm run build');
  assert.ok(install >= 0, 'browser-ssrf job must install dependencies');
  assert.ok(check > install, 'browser-ssrf version:check must follow npm ci');
  assert.ok(chromium > check, 'browser-ssrf version:check must precede Chromium installation');
  assert.ok(build > chromium, 'browser-ssrf must build after Chromium dependencies are installed');
});

test('all build jobs check version mirrors after dependency installation', () => {
  const jobs = [
    ['build-test', 'platform'],
    ['platform', 'browser-ssrf'],
    ['browser-ssrf', null],
  ];
  for (const [name, nextName] of jobs) {
    const job = jobSection(name, nextName);
    const check = job.indexOf('run: npm run version:check');
    const build = job.indexOf('run: npm run build');
    const install = check >= 0 ? job.lastIndexOf('run: npm ci', check) : -1;
    assert.ok(install >= 0, name + ' version check must follow npm ci');
    assert.ok(check > install, name + ' must check version mirrors after dependency installation');
    assert.ok(build > check, name + ' must check version mirrors before build');
  }
  assert.equal(
    CI.split('run: npm run version:check').length - 1,
    jobs.length,
    'update this build-job inventory when CI adds or removes a build job',
  );
});

test('CI uses the read-only check command, never the synchronizing command', () => {
  assert.equal(CI.split('npm run version:sync').length - 1, 0);
  assert.ok(CI.includes('npm run version:check'));
});
