/**
 * Source-contract tests for the Electron main-window navigation boundary.
 * These tests protect the main process policy; they do not replace a real
 * Electron navigation smoke test on each packaged platform.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAIN = path.join(ROOT, 'apps/desktop/src/main/main.ts');

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function extract(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, `missing source boundary: ${endMarker}`);
  return source.slice(start, end);
}

test('electron navigation: only the renderer entry or fixed dev origin is trusted', () => {
  const source = read(MAIN);
  const trusted = extract(source, 'function isTrustedRendererUrl', '\n/** Open only ordinary web links externally;');
  assert.match(trusted, /new URL\(rawUrl\)/);
  assert.match(
    trusted,
    /process\.env\.OPEN_BOT_DEV === '1'[\s\S]*?url\.origin === 'http:\/\/localhost:5173'/,
  );
  assert.match(
    trusted,
    /pathToFileURL\([\s\S]*?path\.join\(__dirname,\s*'\.\.',\s*'renderer',\s*'index\.html'\)[\s\S]*?\)\.href/,
  );
  assert.match(trusted, /return url\.href === appEntry/);
  assert.match(trusted, /catch\s*\{\s*return false;/);
});

test('electron navigation: only credential-free HTTP(S) links can reach the system browser', () => {
  const source = read(MAIN);
  const openExternal = extract(source, 'function openExternalHttpUrl', '\n/** Keep top-level document navigation');
  assert.match(openExternal, /new URL\(rawUrl\)/);
  assert.match(openExternal, /url\.protocol !== 'http:' && url\.protocol !== 'https:'/);
  assert.match(openExternal, /url\.username !== ''/);
  assert.match(openExternal, /url\.password !== ''/);
  assert.match(openExternal, /shell\.openExternal\(url\.href\)\.catch/);
});

test('electron navigation: child windows are always denied and top-level navigation/redirects are guarded', () => {
  const source = read(MAIN);
  const createWindow = extract(
    source,
    'function createWindow(): void {',
    '\n}\n\n/** v0.7 — GIAI ĐOẠN 1',
  );

  assert.match(
    createWindow,
    /webContents\.setWindowOpenHandler\(\(\{ url \}\) => \{[\s\S]*?return \{ action: 'deny' \};[\s\S]*?\}\);/,
    'renderer-created BrowserWindows must be denied',
  );
  assert.match(
    createWindow,
    /on\('will-navigate', \(event, navigationUrl\) => \{\s*guardRendererNavigation\(event, navigationUrl\);\s*\}\)/,
  );
  assert.match(
    createWindow,
    /on\('will-redirect', \(event, navigationUrl\) => \{\s*guardRendererNavigation\(event, navigationUrl\);\s*\}\)/,
  );

  const guard = extract(source, 'function guardRendererNavigation', '\n/** Only the bundled renderer entry');
  assert.match(guard, /if \(isTrustedRendererUrl\(rawUrl\)\) return/);
  assert.match(guard, /event\.preventDefault\(\)/);
  assert.match(guard, /openExternalHttpUrl\(rawUrl\)/);
});
