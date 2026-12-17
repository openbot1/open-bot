import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainSource = readFileSync(path.join(REPO_ROOT, 'apps/desktop/src/main/main.ts'), 'utf8');
const preloadSource = readFileSync(path.join(REPO_ROOT, 'apps/desktop/src/main/preload.ts'), 'utf8');
const ciWorkflow = readFileSync(path.join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8');
const releaseWorkflow = readFileSync(path.join(REPO_ROOT, '.github/workflows/native-draft-release.yml'), 'utf8');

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
  const electronVersion = desktopPackage.devDependencies.electron;
  assert.match(electronVersion, /^45\.\d+\.\d+$/, 'desktop must pin the supported Electron 45 release train');
  assert.equal(lock.packages['apps/desktop'].devDependencies.electron, electronVersion);
  const electronLock = lock.packages['node_modules/electron'];
  assert.equal(electronLock.version, electronVersion);
  assert.match(
    electronLock.resolved,
    new RegExp('/electron-' + electronVersion.replaceAll('.', '\\.') + '\\.tgz$'),
    'lockfile tarball URL must match the exact desktop Electron pin',
  );
  assert.match(electronLock.integrity, /^sha512-/, 'Electron lock integrity must be npm-generated SHA-512');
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


test('CI and native release workflows install the Electron binary required by direct CDP harnesses', () => {
  const ciSteps = [...ciWorkflow.matchAll(/- name: Install Electron runtime binary for direct renderer harnesses\s+run: npx install-electron --no/g)];
  const releaseSteps = [...releaseWorkflow.matchAll(/- name: Install Electron runtime binary for direct renderer harnesses\s+run: npx install-electron --no/g)];
  assert.equal(ciSteps.length, 2, 'Linux shards and platform jobs must install the pinned Electron runtime');
  assert.equal(releaseSteps.length, 3, 'macOS, Windows and Linux release jobs run the full suite and must install Electron');
  assert.equal((ciWorkflow.match(/run: npm ci\n\s+- name: Install Electron runtime binary/g) ?? []).length, 2);
  assert.equal((releaseWorkflow.match(/run: npm ci\n\s+- name: Install Electron runtime binary/g) ?? []).length, 3);
});
),
    'lockfile tarball URL must match the exact desktop Electron pin',
  );
  assert.match(electronLock.integrity, /^sha512-/, 'Electron lock integrity must be npm-generated SHA-512');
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


test('CI and native release workflows install the Electron binary required by direct CDP harnesses', () => {
  const ciSteps = [...ciWorkflow.matchAll(/- name: Install Electron runtime binary for direct renderer harnesses\s+run: npx install-electron --no/g)];
  const releaseSteps = [...releaseWorkflow.matchAll(/- name: Install Electron runtime binary for direct renderer harnesses\s+run: npx install-electron --no/g)];
  assert.equal(ciSteps.length, 2, 'Linux shards and platform jobs must install the pinned Electron runtime');
  assert.equal(releaseSteps.length, 3, 'macOS, Windows and Linux release jobs run the full suite and must install Electron');
  assert.equal((ciWorkflow.match(/run: npm ci\n\s+- name: Install Electron runtime binary/g) ?? []).length, 2);
  assert.equal((releaseWorkflow.match(/run: npm ci\n\s+- name: Install Electron runtime binary/g) ?? []).length, 3);
});
