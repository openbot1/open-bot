import assert from 'node:assert/strict';
import test from 'node:test';

import { readDevToolsPort } from '../scripts/ci/read-devtools-active-port.mjs';

test('packaged smoke retries a transient Windows EBUSY lock on DevToolsActivePort', () => {
  const locked = Object.assign(new Error('file is temporarily locked'), { code: 'EBUSY' });
  assert.equal(readDevToolsPort('C:/temp/electron-profile', () => { throw locked; }), null);
});

test('packaged smoke still rejects malformed active-port contents', () => {
  assert.throws(
    () => readDevToolsPort('/tmp/electron-profile', () => '70000\n/devtools/browser/test\n'),
    /invalid DevTools port/,
  );
  assert.throws(
    () => readDevToolsPort('/tmp/electron-profile', () => '43123\n/not-a-browser\n'),
    /invalid DevToolsActivePort file/,
  );
});

test('packaged smoke does not hide unexpected filesystem failures', () => {
  const denied = Object.assign(new Error('access denied'), { code: 'EACCES' });
  assert.throws(() => readDevToolsPort('/tmp/electron-profile', () => { throw denied; }), denied);
});

test('packaged smoke reads a valid browser port after the file becomes available', () => {
  assert.equal(
    readDevToolsPort('/tmp/electron-profile', () => '43123\n/devtools/browser/test\n'),
    43123,
  );
});
