import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { isRegularFile } from '../scripts/release-credential-paths.mjs';

test('accepts an existing regular credential file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-release-key-'));
  try {
    const keyPath = path.join(dir, 'AuthKey_TEST.p8');
    fs.writeFileSync(keyPath, 'test-only-placeholder');
    assert.equal(isRegularFile(keyPath), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects a directory as a credential file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-release-key-'));
  try {
    assert.equal(isRegularFile(dir), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects a missing credential path', () => {
  const missing = path.join(os.tmpdir(), 'open-bot-missing-notary-key.p8');
  assert.equal(isRegularFile(missing), false);
});

test('rejects an empty or non-string credential path', () => {
  assert.equal(isRegularFile(''), false);
  assert.equal(isRegularFile(null), false);
});
