import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { readDevToolsPort } from '../scripts/ci/read-devtools-active-port.mjs';

const USER_DATA_DIR = path.join('/tmp', 'open-bot-memory-electron-profile');

test('reads the OS-assigned DevTools port from Chromium active-port file', () => {
  assert.equal(
    readDevToolsPort(USER_DATA_DIR, (filePath, encoding) => {
      assert.equal(filePath, path.join(USER_DATA_DIR, 'DevToolsActivePort'));
      assert.equal(encoding, 'utf8');
      return '43127\n/devtools/browser/0123456789abcdef\n';
    }),
    43127,
  );
});

test('treats an unpublished or transiently locked DevToolsActivePort as retryable', () => {
  for (const code of ['ENOENT', 'EBUSY']) {
    const error = Object.assign(new Error(code), { code });
    assert.equal(readDevToolsPort(USER_DATA_DIR, () => { throw error; }), null);
  }
});

test('propagates permanent profile filesystem errors', () => {
  const error = Object.assign(new Error('permission denied'), { code: 'EACCES' });
  assert.throws(() => readDevToolsPort(USER_DATA_DIR, () => { throw error; }), (actual) => actual === error);
});

test('rejects malformed DevToolsActivePort contents and out-of-range ports', () => {
  for (const raw of ['', 'not-a-port\n/devtools/browser/id', '43127\n/websocket/browser/id', '43127']) {
    assert.throws(() => readDevToolsPort(USER_DATA_DIR, () => raw), /invalid DevToolsActivePort/i);
  }
  for (const raw of ['0\n/devtools/browser/id', '65536\n/devtools/browser/id']) {
    assert.throws(() => readDevToolsPort(USER_DATA_DIR, () => raw), /invalid DevTools port/i);
  }
});

test('Memory real-Electron renderer harness uses an isolated Chromium-assigned CDP endpoint', () => {
  const source = readFileSync(new URL('./memory-ui-v095d4.test.mjs', import.meta.url), 'utf8');
  assert.ok(source.includes("import { readDevToolsPort } from '../scripts/ci/read-devtools-active-port.mjs'"));
  assert.ok(source.includes("'--remote-debugging-port=0'"));
  assert.ok(source.includes("'--user-data-dir=' + cdpUserDataDir"));
  assert.ok(source.includes('readDevToolsPort(cdpUserDataDir)'));
  assert.ok(source.includes('childSpawnError'));
  assert.ok(source.includes('childStderr'));
  assert.ok(source.includes('signalHarnessProcessTree'));
  assert.equal(source.includes('CDP_PORT'), false);
  assert.equal(source.includes('process.pid % 200'), false);
});
