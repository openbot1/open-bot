import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('packaged Electron runtime smoke is PR-only, read-only and covers all desktop platforms', () => {
  const workflow = read('.github/workflows/linux-packaged-runtime-smoke.yml');
  const launcher = read('scripts/ci/verify-linux-packaged-electron.mjs');
  const portHelper = read('scripts/ci/read-devtools-active-port.mjs');
  const builder = read('apps/desktop/electron-builder.yml');

  assert.ok(workflow.includes('pull_request:'));
  assert.ok(workflow.includes('push:'));
  assert.ok(workflow.includes('ui/onboarding-professional-first-run-20261219'));
  assert.ok(workflow.includes('ui/eval-harness-packaged-smoke-20261219'));
  assert.ok(workflow.includes('- main'));
  assert.ok(workflow.includes('ui/fleet-console-professional-surface-20261218'));
  assert.ok(workflow.includes('github.event_name'));
  assert.ok(workflow.includes('github.ref'));
  assert.ok(workflow.includes('permissions:\n  contents: read'));
  assert.ok(workflow.includes('persist-credentials: false'));
  assert.ok(workflow.includes('actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803'));
  assert.ok(workflow.includes('actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38'));
  assert.ok(workflow.includes('node-version: "24.24.0"'));
  assert.ok(workflow.includes('npm --version') && workflow.includes('11.21.3'), 'packaged smoke must pin the exact Node/npm toolchain');
  assert.ok(workflow.includes('cancel-in-progress: true'));
  for (const platform of ['Linux', 'Windows', 'macOS']) assert.ok(workflow.includes('label: ' + platform));
  assert.ok(workflow.includes('npm run dist:linux'));
  assert.ok(workflow.includes('npm run dist:win'));
  assert.ok(workflow.includes('npm run dist:mac'));
  assert.ok(workflow.includes('--publish never'));
  assert.ok(workflow.includes('verify-linux-packaged-electron.mjs'));
  assert.ok(!workflow.includes('secrets.'));
  assert.ok(!workflow.includes('GH_TOKEN'));
  assert.ok(!workflow.includes('upload-artifact'));
  assert.ok(!workflow.includes('workflow_dispatch'));
  assert.ok(builder.includes('executableName: open-bot'));

  assert.ok(launcher.includes("path.join(packaged.resourcesDir, 'app.asar')"));
  assert.ok(launcher.includes('window.openBot'));
  assert.ok(launcher.includes('rootMounted'));
  assert.ok(launcher.includes('signalPackagedApp'));
  assert.ok(launcher.includes("execFileSync('taskkill'"), 'Windows cleanup must terminate the Electron process tree');
  assert.ok(launcher.includes("'/T'") && launcher.includes("'/F'"), 'Windows cleanup must use taskkill tree/force flags');
  assert.ok(launcher.includes('maxRetries: 8') && launcher.includes('retryDelay: 250'), 'temporary profile cleanup must retry transient Windows file locks');
  assert.ok(portHelper.includes('DevToolsActivePort'));
  assert.ok(portHelper.includes('EBUSY'));
});
