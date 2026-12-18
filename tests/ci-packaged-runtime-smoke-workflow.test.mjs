import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('packaged Electron runtime smoke is read-only and covers all desktop platforms', () => {
  const workflow = read('.github/workflows/linux-packaged-runtime-smoke.yml');
  const launcher = read('scripts/ci/verify-linux-packaged-electron.mjs');
  const portHelper = read('scripts/ci/read-devtools-active-port.mjs');

  assert.ok(workflow.includes('ui/fleet-console-professional-surface-20261218'));
  assert.ok(workflow.includes('pull_request:'));
  assert.ok(workflow.includes('permissions:\n  contents: read'));
  for (const platform of ['Linux', 'Windows', 'macOS']) assert.ok(workflow.includes('label: ' + platform));
  assert.ok(workflow.includes('npm run dist:linux'));
  assert.ok(workflow.includes('npm run dist:win'));
  assert.ok(workflow.includes('npm run dist:mac'));
  assert.ok(workflow.includes('verify-linux-packaged-electron.mjs'));
  assert.ok(workflow.includes('persist-credentials: false'));
  assert.ok(!workflow.includes('secrets.'));
  assert.ok(!workflow.includes('GH_TOKEN'));
  assert.ok(!workflow.includes('publish always'));
  assert.ok(!workflow.includes('upload-artifact'));

  assert.ok(launcher.includes("path.join(packaged.resourcesDir, 'app.asar')"));
  assert.ok(launcher.includes('window.openBot'));
  assert.ok(launcher.includes('rootMounted'));
  assert.ok(launcher.includes('let lastEvaluationTimeout = null;'));
  assert.ok(launcher.includes('Math.min(5_000, Math.max(1, readyDeadline - Date.now()))'));
  assert.ok(launcher.includes("error.message !== 'Timed out waiting for packaged renderer evaluation'"));
  assert.ok(launcher.includes('signalPackagedApp'));
  assert.ok(portHelper.includes('DevToolsActivePort'));
  assert.ok(portHelper.includes('EBUSY'));
});
