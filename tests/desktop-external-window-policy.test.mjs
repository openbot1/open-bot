import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { handleExternalWindowOpen, resolveExternalHttpUrl } from '../apps/desktop/src/main/externalUrl.ts';

test('external link resolver accepts only credential-free HTTP(S) URLs', () => {
  assert.equal(resolveExternalHttpUrl('https://example.com/login?flow=1'), 'https://example.com/login?flow=1');
  assert.equal(resolveExternalHttpUrl('http://localhost:43127/callback'), 'http://localhost:43127/callback');
  assert.equal(resolveExternalHttpUrl('HTTPS://EXAMPLE.COM/path'), 'https://example.com/path');

  for (const value of [
    '',
    'not a URL',
    '//example.com/path',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'ftp://example.com/file',
    'https://user:password@example.com/login',
    'http://:80/path',
    'x'.repeat(8193),
    null,
    42,
  ]) {
    assert.equal(resolveExternalHttpUrl(value), null, `reject ${String(value).slice(0, 80)}`);
  }
});

test('external popup handler always denies child windows and delegates only safe HTTP(S) URLs', async () => {
  const opened = [];
  let failures = 0;
  const onFailure = () => { failures += 1; };
  const openExternal = (url) => { opened.push(url); };

  const valid = handleExternalWindowOpen({ url: 'https://example.com/login' }, openExternal, onFailure);
  assert.deepEqual(valid, { action: 'deny' });
  assert.deepEqual(opened, ['https://example.com/login']);

  for (const url of ['javascript:alert(1)', 'file:///tmp/secret', 'data:text/html,unsafe', 'https://user:pass@example.com']) {
    const denied = handleExternalWindowOpen({ url }, openExternal, onFailure);
    assert.deepEqual(denied, { action: 'deny' });
  }
  assert.deepEqual(opened, ['https://example.com/login'], 'invalid URLs never reach the system opener');
  assert.equal(failures, 0);

  handleExternalWindowOpen(
    { url: 'https://example.com/failure' },
    () => Promise.reject(new Error('system browser unavailable')),
    onFailure,
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(failures, 1, 'rejected system-browser opens are contained and reported');

  handleExternalWindowOpen(
    { url: 'https://example.com/synchronous-failure' },
    () => { throw new Error('synchronous open failure'); },
    onFailure,
  );
  assert.equal(failures, 2, 'synchronous opener failures are contained and reported');
});

test('Electron main window denies popup creation and delegates HTTP(S) links to the system browser', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/main/main.ts', import.meta.url),
    'utf8',
  );
  const start = source.indexOf('function createWindow(): void {');
  const end = source.indexOf('function createSplashWindow(): void {', start);
  assert.ok(start >= 0 && end > start, 'main window factory must remain identifiable');
  const createWindow = source.slice(start, end);
  const policy = createWindow.indexOf('setWindowOpenHandler');
  const firstLoad = createWindow.indexOf('mainWindow.loadURL');
  const fileLoad = createWindow.indexOf('mainWindow.loadFile');
  assert.ok(policy >= 0, 'main window must install a popup policy');
  assert.ok(firstLoad < 0 || policy < firstLoad, 'popup policy must be installed before loading renderer content');
  assert.ok(fileLoad < 0 || policy < fileLoad, 'popup policy must be installed before loading renderer content');
  assert.match(createWindow, /handleExternalWindowOpen\(/);
  assert.match(createWindow, /\(url\) => shell\.openExternal\(url\)/);
  const policySource = readFileSync(
    new URL('../apps/desktop/src/main/externalUrl.ts', import.meta.url),
    'utf8',
  );
  assert.match(policySource, /return \{ action: 'deny' \};/,
    'the shared popup policy must always deny Electron child-window creation');
});
