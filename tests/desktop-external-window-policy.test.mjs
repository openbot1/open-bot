import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  handleExternalWindowOpen,
  isTrustedMainWindowNavigation,
  resolveExternalHttpUrl,
  resolveExternalMailtoUrl,
  resolveExternalLink,
} from '../apps/desktop/src/main/externalUrl.ts';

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

test('external mail links retain the Markdown-supported mailto scheme without allowing URI authorities', () => {
  assert.equal(resolveExternalMailtoUrl('mailto:help@example.com'), 'mailto:help@example.com');
  assert.equal(
    resolveExternalMailtoUrl('mailto:help@example.com?subject=Open%20Bot&body=Hello'),
    'mailto:help@example.com?subject=Open%20Bot&body=Hello',
  );
  assert.equal(resolveExternalLink('mailto:help@example.com'), 'mailto:help@example.com');
  assert.equal(resolveExternalMailtoUrl('mailto:?subject=Open%20Bot'), 'mailto:?subject=Open%20Bot');
  assert.equal(resolveExternalLink('https://example.com/path'), 'https://example.com/path');

  for (const value of [
    'mailto:',
    'mailto://example.com/path',
    'mailto://user:pass@example.com',
    'mailto:help@example.com' + String.fromCharCode(13, 10) + 'Bcc:attacker@example.com',
    'mailto:help@example.com?subject=%0d%0aBcc%3Aattacker%40example.com',
    'mailto:help@example.com?subject=%250d%250aBcc%3Aattacker%40example.com',
    'mailto:help@example.com?subject=%25250d%25250aBcc%3Aattacker%40example.com',
    'mailto:help@example.com?subject=%E0%A4%A',
    'javascript:alert(1)',
    'file:///tmp/secret',
    'tel:+12025550123',
  ]) {
    assert.equal(resolveExternalMailtoUrl(value), null, 'reject mailto/non-mail URL: ' + JSON.stringify(value));
    assert.equal(resolveExternalLink(value), null, 'reject unsupported external URL: ' + JSON.stringify(value));
  }
});

test('main-window navigation permits only the trusted renderer entry document', () => {
  const trustedFile = 'file:///opt/open-bot/renderer/index.html';
  assert.equal(
    isTrustedMainWindowNavigation('file:///opt/open-bot/renderer/index.html?source=app#chat', trustedFile),
    true,
  );
  assert.equal(isTrustedMainWindowNavigation('file:///opt/open-bot/renderer/other.html', trustedFile), false);
  assert.equal(isTrustedMainWindowNavigation('file://remote-host/opt/open-bot/renderer/index.html', trustedFile), false);
  assert.equal(isTrustedMainWindowNavigation('https://example.com/', trustedFile), false);

  const trustedDev = 'http://localhost:5173/';
  assert.equal(isTrustedMainWindowNavigation('http://localhost:5173/?hot=1#settings', trustedDev), true);
  assert.equal(isTrustedMainWindowNavigation('http://user@localhost:5173/', trustedDev), false);
  assert.equal(isTrustedMainWindowNavigation('http://localhost:5174/', trustedDev), false);
  assert.equal(isTrustedMainWindowNavigation('http://localhost:5173/attacker.html', trustedDev), false);
  assert.equal(isTrustedMainWindowNavigation('https://localhost:5173/', trustedDev), false);
});

test('external popup handler always denies child windows and delegates only safe HTTP(S)/mailto URLs', async () => {
  const opened = [];
  let failures = 0;
  const onFailure = () => { failures += 1; };
  const openExternal = (url) => { opened.push(url); };

  const valid = handleExternalWindowOpen({ url: 'https://example.com/login' }, openExternal, onFailure);
  assert.deepEqual(valid, { action: 'deny' });
  const mailto = handleExternalWindowOpen({ url: 'mailto:help@example.com?subject=Open%20Bot' }, openExternal, onFailure);
  assert.deepEqual(mailto, { action: 'deny' });
  assert.deepEqual(opened, ['https://example.com/login', 'mailto:help@example.com?subject=Open%20Bot']);

  for (const url of ['javascript:alert(1)', 'file:///tmp/secret', 'data:text/html,unsafe', 'ftp://example.com/file', 'tel:+12025550123', 'mailto:', 'mailto://example.com/path', 'https://user:pass@example.com']) {
    const denied = handleExternalWindowOpen({ url }, openExternal, onFailure);
    assert.deepEqual(denied, { action: 'deny' });
  }
  assert.deepEqual(opened, ['https://example.com/login', 'mailto:help@example.com?subject=Open%20Bot'], 'invalid URLs never reach the system opener');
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

test('Electron main window denies popup creation and delegates HTTP(S)/mailto links to the system handler', () => {
  const source = readFileSync(
    new URL('../apps/desktop/src/main/main.ts', import.meta.url),
    'utf8',
  );
  const start = source.indexOf('function createWindow(): void {');
  const end = source.indexOf('function createSplashWindow(): void {', start);
  assert.ok(start >= 0 && end > start, 'main window factory must remain identifiable');
  const createWindow = source.slice(start, end);
  const popupPolicy = createWindow.indexOf('setWindowOpenHandler');
  const navigatePolicy = createWindow.indexOf("webContents.on('will-navigate'");
  const redirectPolicy = createWindow.indexOf("webContents.on('will-redirect'");
  const firstLoad = createWindow.indexOf('mainWindow.loadURL');
  const fileLoad = createWindow.indexOf('mainWindow.loadFile');
  assert.ok(popupPolicy >= 0, 'main window must install a popup policy');
  assert.ok(navigatePolicy >= 0, 'main window must block same-window external navigation');
  assert.ok(redirectPolicy >= 0, 'main window must block external main-frame redirects');
  for (const policy of [popupPolicy, navigatePolicy, redirectPolicy]) {
    assert.ok(firstLoad < 0 || policy < firstLoad, 'security policy must be installed before loading renderer content');
    assert.ok(fileLoad < 0 || policy < fileLoad, 'security policy must be installed before loading renderer content');
  }
  assert.match(createWindow, /isTrustedMainWindowNavigation\(/);
  assert.match(createWindow, /handleMainFrameNavigation/);
  assert.match(createWindow, /if \(isMainFrame === false\) return;/,
    'subframe redirects must not be misrouted to the system browser');
  assert.match(createWindow, /handleMainFrameNavigation\(event, url\)/);
  assert.match(createWindow, /handleExternalWindowOpen\(/);
  assert.match(createWindow, /\(externalUrl\) => shell\.openExternal\(externalUrl\)/);
  const policySource = readFileSync(
    new URL('../apps/desktop/src/main/externalUrl.ts', import.meta.url),
    'utf8',
  );
  assert.match(policySource, /return \{ action: 'deny' \};/,
    'the shared popup policy must always deny Electron child-window creation');
});
