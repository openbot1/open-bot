import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const record = fs.readFileSync(
  path.join(here, '..', 'docs', 'ops', 'WINDOWS-CI-FAST-FAILURE-EVIDENCE-RECORD-20261130.md'),
  'utf8',
);

test('the evidence record keeps the root cause unknown and release on HOLD', () => {
  assert.ok(record.includes('ROOT CAUSE UNKNOWN'));
  assert.ok(record.includes('release remains **HOLD**'));
  assert.ok(record.includes('does not independently prove'));
});

test('the record binds evidence to the exact PR head and merge candidate', () => {
  assert.ok(record.includes('15449281601a993e507ba50828c2d3a7c167df81'));
  assert.ok(record.includes('e3b82e1a4c1e601db7728c0d7d82b57d73a08188'));
  assert.ok(record.includes('75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc'));
  assert.ok(record.includes('46387670143'));
});

test('both Windows jobs and their distinct outcomes are retained', () => {
  assert.ok(record.includes('141741984738'));
  assert.ok(record.includes('141741985265'));
  assert.ok(record.includes('platform tests (windows-latest)'));
  assert.ok(record.includes('build + typecheck + test (windows-latest)'));
});

test('the record captures the failed command and exact diagnostic', () => {
  assert.ok(record.includes('npm run version:check'));
  assert.ok(record.includes('node scripts/sync-version.mjs --check'));
  assert.ok(record.includes('Version metadata is out of sync with root version 0.2.0:'));
  assert.ok(record.includes('Process'));
  assert.ok(record.includes('exit code'));
});

test('the runtime context is captured without treating it as universal', () => {
  assert.ok(record.includes('Windows Server 2025'));
  assert.ok(record.includes('windows-2025-vs2026'));
  assert.ok(record.includes('2.56.1.windows.1'));
  assert.ok(record.includes('v24.22.3'));
  assert.ok(record.includes('11.19.1'));
  assert.ok(record.includes('do not generalize them to every Windows failure'));
});

test('the source-object discrepancy is documented without a causal claim', () => {
  assert.ok(record.includes('09a39fc7a923c229b37321591d5b56e59c8c2b55'));
  assert.ok(record.includes('APP_VERSION = "0.2.0"'));
  assert.ok(record.includes('currentSource !== generatedVersionSource'));
  assert.ok(record.includes('does **not** resolve the discrepancy or establish its cause'));
});

test('successful and unfinished non-Windows jobs are distinguished', () => {
  assert.ok(record.includes('platform tests (ubuntu-latest)'));
  assert.ok(record.includes('Ubuntu build/test job was still in progress'));
  assert.ok(record.includes('both macOS jobs were queued'));
  assert.ok(record.includes('do not establish a green matrix'));
});

test('next evidence requires runtime bytes and expected buffer before changes', () => {
  assert.ok(record.includes('Raw bytes read by the process'));
  assert.ok(record.includes('expected generated buffer'));
  assert.ok(record.includes('owner-authorized, controlled reproduction'));
  assert.ok(record.includes('Capture these as read-only observations'));
});

test('the record prohibits speculative fixes and gate weakening', () => {
  assert.ok(record.includes('Do not run `version:sync`'));
  assert.ok(record.includes('alter line endings or Git attributes'));
  assert.ok(record.includes('bypass the check'));
  assert.ok(record.includes('No fix is proposed or authorized'));
});
