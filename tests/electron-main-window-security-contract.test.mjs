/**
 * Regression contract for the Electron desktop security boundary.
 *
 * Keep the production BrowserWindow sandboxed and route renderer event
 * subscriptions through the preload's explicit channel allowlist.
 * These are source-level invariants; CI must still run this test on the
 * exact PR head, and a green source test is not a runtime Electron smoke test.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAIN = path.join(ROOT, 'apps/desktop/src/main/main.ts');
const PRELOAD = path.join(ROOT, 'apps/desktop/src/main/preload.ts');

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

test('electron security: the production main window keeps its isolated sandboxed preload', () => {
  const source = read(MAIN);
  const start = source.indexOf('function createWindow(): void {');
  assert.notEqual(start, -1, 'main.ts phải có createWindow()');

  const end = source.indexOf('\n}\n\n/** v0.7', start);
  assert.notEqual(end, -1, 'không xác định được toàn bộ createWindow()');
  const createWindow = source.slice(start, end);
  const match = createWindow.match(/webPreferences:\s*\{([\s\S]*?)\n\s*\},/);
  assert.ok(match, 'main BrowserWindow phải khai báo webPreferences');
  const preferences = match[1];

  assert.match(
    preferences,
    /preload:\s*path\.join\(__dirname,\s*'preload\.js'\)/,
    'main window phải dùng preload đã kiểm soát',
  );
  assert.match(preferences, /^\s*contextIsolation:\s*true\s*,?$/m);
  assert.match(preferences, /^\s*nodeIntegration:\s*false\s*,?$/m);
  assert.match(preferences, /^\s*sandbox:\s*true\s*,?$/m);
  assert.doesNotMatch(preferences, /^\s*webSecurity:\s*false\s*,?$/m);
  assert.doesNotMatch(preferences, /^\s*allowRunningInsecureContent:\s*true\s*,?$/m);
});

test('electron security: preload checks the event-channel allowlist before attaching listeners', () => {
  const source = read(PRELOAD);
  assert.match(
    source,
    /const ALLOWED_SUBSCRIBE_CHANNELS:\s*ReadonlySet<string>\s*=\s*new Set\(\[/,
    'preload phải khai báo allowlist tường minh cho IPC event subscriptions',
  );
  assert.ok(source.includes("'chat:delta'"), 'allowlist phải giữ channel chat đã công bố');

  const start = source.indexOf('function subscribe<T>');
  assert.notEqual(start, -1, 'preload phải có subscribe helper');
  const end = source.indexOf('\n}\n', start);
  assert.notEqual(end, -1, 'không xác định được subscribe helper');
  const helper = source.slice(start, end);

  const guard = helper.indexOf('if (!ALLOWED_SUBSCRIBE_CHANNELS.has(channel))');
  const listener = helper.indexOf('ipcRenderer.on(channel, listener as never)');
  assert.notEqual(guard, -1, 'subscribe phải kiểm tra allowlist');
  assert.ok(listener > guard, 'không được gắn IPC listener trước khi kiểm tra allowlist');
  assert.match(
    helper.slice(guard, listener),
    /return\s*\(\)\s*=>\s*undefined/,
    'channel không được phép phải trả về unsubscribe no-op',
  );

  const directListenerCalls = source.match(/ipcRenderer\.on\(/g) ?? [];
  assert.equal(
    directListenerCalls.length,
    1,
    'mọi IPC event subscription phải đi qua helper có allowlist',
  );
});
