import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { readDevToolsPort } from '../scripts/ci/read-devtools-active-port.mjs';

const USER_DATA_DIR = path.join('/tmp', 'open-bot-electron-profile');

test('reads the OS-assigned DevTools port from the profile active-port file', () => {
  const port = readDevToolsPort(USER_DATA_DIR, (filePath, encoding) => {
    assert.equal(filePath, path.join(USER_DATA_DIR, 'DevToolsActivePort'));
    assert.equal(encoding, 'utf8');
    return '43127\n/devtools/browser/0123456789abcdef\n';
  });

  assert.equal(port, 43127);
});

test('treats an unpublished or transiently locked file as retryable', () => {
  for (const code of ['ENOENT', 'EBUSY']) {
    const error = Object.assign(new Error(code), { code });
    assert.equal(
      readDevToolsPort(USER_DATA_DIR, () => { throw error; }),
      null,
      `${code} should let the bounded caller retry`,
    );
  }
});

test('propagates permanent filesystem errors instead of masking them', () => {
  const error = Object.assign(new Error('permission denied'), { code: 'EACCES' });
  assert.throws(
    () => readDevToolsPort(USER_DATA_DIR, () => { throw error; }),
    (actual) => actual === error,
  );
});

test('rejects malformed active-port content rather than guessing', () => {
  for (const raw of [
    '',
    'not-a-port\n/devtools/browser/id',
    '43127\n/websocket/browser/id',
    '43127',
  ]) {
    assert.throws(
      () => readDevToolsPort(USER_DATA_DIR, () => raw),
      /invalid DevToolsActivePort file/i,
      `expected malformed content to fail closed: ${JSON.stringify(raw)}`,
    );
  }
});

test('rejects port numbers outside the TCP port range', () => {
  for (const raw of [
    '0\n/devtools/browser/id',
    '65536\n/devtools/browser/id',
    '999999999999999999999999999999\n/devtools/browser/id',
  ]) {
    assert.throws(
      () => readDevToolsPort(USER_DATA_DIR, () => raw),
      /invalid DevTools port/i,
      `expected invalid port to fail closed: ${JSON.stringify(raw)}`,
    );
  }
});


test('Tasks badge and marketplace renderer smoke uses the shared OS-assigned CDP port helper', () => {
  const source = readFileSync(
    new URL('./tasks-badge-marketplace-preview-v077-renderer.test.mjs', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { readDevToolsPort } from '../scripts/ci/read-devtools-active-port.mjs'"));
  assert.ok(source.includes("'--remote-debugging-port=0'"));
  assert.ok(source.includes("'--user-data-dir=' + cdpUserDataDir"));
  assert.ok(source.includes('readDevToolsPort(cdpUserDataDir)'));
  assert.ok(source.includes('childSpawnError'));
  assert.ok(source.includes('childStderr'));
  assert.equal(source.includes('CDP_PORT'), false);
  assert.equal(source.includes('process.pid % 200'), false);
});


test('SkillsView real Electron smoke uses the shared OS-assigned CDP port helper', () => {
  const source = readFileSync(
    new URL('./skills-view-v066b-smoke.test.mjs', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { readDevToolsPort } from '../scripts/ci/read-devtools-active-port.mjs'"));
  assert.ok(source.includes("'--remote-debugging-port=0'"));
  assert.ok(source.includes("'--user-data-dir=' + cdpUserDataDir"));
  assert.ok(source.includes('readDevToolsPort(cdpUserDataDir)'));
  assert.ok(source.includes('childSpawnError'));
  assert.ok(source.includes('childStderr'));
  assert.equal(source.includes('CDP_PORT'), false);
  assert.equal(source.includes('process.pid % 300'), false);
});


test('Bot description real Electron smoke uses the shared OS-assigned CDP port helper', () => {
  const source = readFileSync(
    new URL('./bot-description-v077-renderer.test.mjs', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("import { readDevToolsPort } from '../scripts/ci/read-devtools-active-port.mjs'"));
  assert.ok(source.includes("'--remote-debugging-port=0'"));
  assert.ok(source.includes("'--user-data-dir=' + cdpUserDataDir"));
  assert.ok(source.includes('readDevToolsPort(cdpUserDataDir)'));
  assert.ok(source.includes('childSpawnError'));
  assert.ok(source.includes('childStderr'));
  assert.equal(source.includes('CDP_PORT'), false);
  assert.equal(source.includes('process.pid % 200'), false);
});
