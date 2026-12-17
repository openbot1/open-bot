import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainSource = readFileSync(path.join(REPO_ROOT, 'apps/desktop/src/main/main.ts'), 'utf8');
const preloadSource = readFileSync(path.join(REPO_ROOT, 'apps/desktop/src/main/preload.ts'), 'utf8');

test('every desktop BrowserWindow keeps the sandboxed, isolated renderer boundary', () => {
  const windows = [...mainSource.matchAll(/new BrowserWindow\s*\(\s*\{([\s\S]*?)^\s{2}\}\);/gm)];
  assert.equal(windows.length, 2, 'review the security contract whenever a BrowserWindow is added or removed');

  for (const [index, match] of windows.entries()) {
    const options = match[1];
    assert.match(options, /contextIsolation\s*:\s*true/, `BrowserWindow ${index + 1} must keep context isolation`);
    assert.match(options, /nodeIntegration\s*:\s*false/, `BrowserWindow ${index + 1} must disable Node integration`);
    assert.match(options, /sandbox\s*:\s*true/, `BrowserWindow ${index + 1} must remain sandboxed`);
  }
});

test('preload exposes only the narrow openBot bridge as its runtime Electron import', () => {
  const runtimeImports = [...preloadSource.matchAll(/^import(?!\s+type\b)[^\n]*$/gm)].map((match) => match[0].trim());
  assert.deepEqual(runtimeImports, [`import { contextBridge, ipcRenderer } from 'electron';`]);
  assert.match(preloadSource, /contextBridge\.exposeInMainWorld\(\s*['"]openBot['"]\s*,\s*openBot\s*\)/);
  assert.doesNotMatch(preloadSource, /contextBridge\.exposeInMainWorld\([^)]*ipcRenderer/s);
});

test('sandboxed preload avoids Node globals and built-ins removed in Electron 45', () => {
  for (const globalName of ['Buffer', 'setImmediate', 'clearImmediate']) {
    assert.doesNotMatch(preloadSource, new RegExp(`\\b${globalName}\\b`), `preload must not depend on the ${globalName} global`);
  }

  const removedBuiltins = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](?:node:)?(?:events|timers|url)['"]/;
  assert.doesNotMatch(preloadSource, removedBuiltins, 'sandboxed preload must not import removed Node built-ins');
});

test('desktop manifest and lockfile pin the same supported Electron release and native rebuild packages', () => {
  const desktopPackage = JSON.parse(readFileSync(path.join(REPO_ROOT, 'apps/desktop/package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package-lock.json'), 'utf8'));
  assert.equal(desktopPackage.devDependencies.electron, '45.8.0');
  assert.equal(lock.packages['apps/desktop'].devDependencies.electron, '45.8.0');
  assert.equal(lock.packages['node_modules/electron'].version, '45.8.0');
  for (const name of [
    'node_modules/@electron/rebuild',
    'node_modules/@napi-rs/canvas',
    'node_modules/tree-sitter-javascript',
    'node_modules/tree-sitter-python',
    'node_modules/tree-sitter-typescript',
    'node_modules/node-addon-api',
    'node_modules/node-gyp-build',
  ]) {
    assert.ok(lock.packages[name], `lockfile must retain referenced native / ABI package ${name}`);
  }
});
