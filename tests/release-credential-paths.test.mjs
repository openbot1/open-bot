import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { isAppleApiKeyCredential, isRegularFile } from '../scripts/release-credential-paths.mjs';

test('regular credential metadata accepts an existing file and rejects a directory', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-release-key-'));
  try {
    const keyPath = path.join(dir, 'AuthKey_TEST.p8');
    fs.writeFileSync(keyPath, 'test-only-placeholder');
    assert.equal(isRegularFile(keyPath), true);
    assert.equal(isRegularFile(dir), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Apple API key validation accepts a regular .p8 file path case-insensitively', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-apple-key-'));
  try {
    const keyPath = path.join(dir, 'AuthKey_TEST.P8');
    fs.writeFileSync(keyPath, 'test-only-placeholder');
    assert.equal(isAppleApiKeyCredential(keyPath), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Apple API key validation rejects an existing file with a different extension', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-apple-key-'));
  try {
    const keyPath = path.join(dir, 'AuthKey_TEST.pem');
    fs.writeFileSync(keyPath, 'test-only-placeholder');
    assert.equal(isAppleApiKeyCredential(keyPath), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Apple API key validation rejects a directory whose name ends in .p8', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-apple-key-'));
  const keyPath = path.join(parent, 'AuthKey_TEST.p8');
  try {
    fs.mkdirSync(keyPath);
    assert.equal(isAppleApiKeyCredential(keyPath), false);
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test('Apple API key validation rejects missing .p8 paths, empty values and non-strings', () => {
  assert.equal(isAppleApiKeyCredential(path.join(os.tmpdir(), 'open-bot-missing-key.p8')), false);
  assert.equal(isAppleApiKeyCredential(''), false);
  assert.equal(isAppleApiKeyCredential(null), false);
});

test('Apple API key validation accepts one-line standard Base64 file contents', () => {
  const pemFixture = '-----BEGIN PRIVATE KEY-----\nfixture-only-test-key\n-----END PRIVATE KEY-----\n';
  const encoded = Buffer.from(pemFixture, 'utf8').toString('base64');
  assert.equal(encoded.includes('\n'), false);
  assert.equal(isAppleApiKeyCredential(encoded), true);
});

test('Apple API key validation rejects raw PEM, malformed Base64 and line-wrapped Base64', () => {
  const encoded = Buffer.from('fixture-only-test-key', 'utf8').toString('base64');
  assert.equal(isAppleApiKeyCredential('-----BEGIN PRIVATE KEY-----'), false);
  assert.equal(isAppleApiKeyCredential('Zm9v*'), false);
  assert.equal(isAppleApiKeyCredential(encoded.slice(0, -1)), false);
  assert.equal(isAppleApiKeyCredential(encoded.slice(0, 4) + '\n' + encoded.slice(4)), false);
  assert.equal(isAppleApiKeyCredential('-w=='), false);
});

test('macOS release preflight uses the dual-form Apple API key credential guard', () => {
  const source = fs.readFileSync(new URL('../scripts/release-preflight.mjs', import.meta.url), 'utf8');
  assert.match(source, /import \{ isAppleApiKeyCredential \} from '\.\/release-credential-paths\.mjs';/);
  assert.match(source, /if \(!isAppleApiKeyCredential\(process\.env\.APPLE_API_KEY\)\)/);
});
