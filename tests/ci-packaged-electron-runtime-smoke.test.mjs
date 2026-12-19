import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('packaged Electron smoke is PR-only, read-only and covers all desktop platforms', () => {
  const workflow = read('.github/workflows/packaged-electron-runtime-smoke.yml');
  assert.ok(workflow.includes('pull_request:'));
  assert.ok(workflow.includes('permissions:') && workflow.includes('contents: read'));
  assert.ok(workflow.includes('persist-credentials: false'));
  assert.ok(workflow.includes('cancel-in-progress: true'));
  for (const platform of ['Linux', 'Windows', 'macOS']) {
    assert.ok(workflow.includes('label: ' + platform), 'missing ' + platform + ' matrix entry');
  }
  for (const command of ['npm run dist:linux', 'npm run dist:win', 'npm run dist:mac']) {
    assert.ok(workflow.includes(command), 'missing platform build: ' + command);
  }
  assert.ok(workflow.includes('--publish never'));
  assert.ok(workflow.includes('verify-packaged-electron.mjs'));
  assert.ok(workflow.includes('install-linux-test-deps.sh'));
  assert.ok(!workflow.includes('workflow_dispatch'));
  assert.ok(!workflow.includes('upload-artifact'));
  assert.ok(!workflow.includes('secrets.'));
  assert.ok(!workflow.includes('GH_TOKEN'));
});

test('packaged Electron verifier checks app.asar, renderer mount, preload and cleans the process tree', () => {
  const verifier = read('scripts/ci/verify-packaged-electron.mjs');
  for (const fragment of [
    "path.join(packaged.resourcesDir, 'app.asar')",
    "window.openBot",
    'rootMounted',
    'preloadBridge',
    '--remote-debugging-port=0',
    'signalPackagedApp',
    "execFileSync('taskkill'",
    "'/T'",
    "'/F'",
    "process.kill(-proc.pid",
    "rmSync(userDataDir, { recursive: true, force: true",
  ]) {
    assert.ok(verifier.includes(fragment), 'missing packaged smoke contract: ' + fragment);
  }
});
