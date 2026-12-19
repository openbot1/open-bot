import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

test('the pinned Electron binary is approved through npm install-script policy', () => {
  const rootManifest = JSON.parse(read('package.json'));
  const desktopManifest = JSON.parse(read('apps/desktop/package.json'));
  const version = desktopManifest.devDependencies.electron;
  const approval = 'electron@' + version;

  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(rootManifest.allowScripts?.[approval], true, 'only the reviewed exact Electron version is approved');
  assert.deepEqual(
    Object.keys(rootManifest.allowScripts ?? {}).filter((entry) => entry.startsWith('electron@')),
    [approval],
    'Electron install-script approval must remain version-pinned',
  );

  const ciWorkflow = read('.github/workflows/ci.yml');
  const releaseWorkflow = read('.github/workflows/native-draft-release.yml');
  assert.match(ciWorkflow, /run: npm ci/, 'CI installs the package whose approved postinstall downloads Electron');
  assert.match(releaseWorkflow, /run: npm ci/, 'native release targets install the same approved Electron package');
  assert.doesNotMatch(ciWorkflow, /npx install-electron/, 'do not invoke a nonexistent installer executable');
  assert.doesNotMatch(releaseWorkflow, /npx install-electron/, 'do not invoke a nonexistent installer executable');
});
