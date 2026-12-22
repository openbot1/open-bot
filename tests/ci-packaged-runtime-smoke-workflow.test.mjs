import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('packaged Electron runtime smoke is pull-request-only, read-only and covers all desktop platforms', () => {
  const workflow = read('.github/workflows/packaged-electron-runtime-smoke.yml');
  const builder = read('apps/desktop/electron-builder.yml');

  assert.ok(workflow.includes('pull_request:'), 'packaged smoke must run for pull requests');
  assert.ok(workflow.includes('branches: ["**"]'), 'all PR target branches must receive package validation');
  assert.equal(/^  push:/m.test(workflow), false, 'packaged validation must not create duplicate push runs');
  assert.equal(workflow.includes('workflow_dispatch:'), false, 'packaged smoke must not be manually dispatched');
  assert.ok(workflow.includes('permissions:') && workflow.includes('contents: read'), 'workflow must be read-only');
  assert.ok(workflow.includes('persist-credentials: false'), 'checkout must not persist write credentials');
  assert.ok(workflow.includes('actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803'));
  assert.ok(workflow.includes('actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38'));
  assert.ok(workflow.includes('node-version: "24.24.0"'));
  assert.ok(workflow.includes('npm --version') && workflow.includes('11.21.3'), 'packaged smoke must pin the exact Node/npm toolchain');
  assert.ok(workflow.includes('cancel-in-progress: true'));
  assert.ok(workflow.includes('timeout-minutes: 60'));
  for (const platform of ['Linux', 'Windows', 'macOS']) {
    assert.ok(workflow.includes('label: ' + platform), platform + ' must be in the package matrix');
  }
  for (const command of ['npm run dist:linux', 'npm run dist:win', 'npm run dist:mac']) {
    assert.ok(workflow.includes(command), command + ' must be built');
  }
  assert.ok(workflow.includes('--publish never'), 'all package builds must disable publishing');
  assert.ok(workflow.includes('--config.win.forceCodeSigning=false'), 'Windows validation must not require signing secrets');
  assert.ok(workflow.includes('--config.mac.notarize=false'), 'macOS validation must not notarize');
  assert.ok(workflow.includes('xvfb-run -a node scripts/ci/verify-packaged-electron.mjs'), 'Linux packaged smoke must run under a virtual display');
  assert.ok(workflow.includes('node scripts/ci/verify-packaged-electron.mjs'));
  for (const forbidden of ['contents: write', 'secrets.', 'GH_TOKEN', 'npm publish', 'gh release', 'workflow_dispatch']) {
    assert.equal(workflow.includes(forbidden), false, 'packaged validation must not contain ' + forbidden);
  }
  assert.equal(workflow.includes('upload-artifact'), false, 'packaged validation must not upload or publish the application');
  assert.ok(builder.includes('executableName: open-bot'));
});

test('packaged verifier exercises the real Electron preload and fails closed on security posture', () => {
  const launcher = read('scripts/ci/verify-packaged-electron.mjs');
  const portHelper = read('scripts/ci/read-devtools-active-port.mjs');
  const builder = read('apps/desktop/electron-builder.yml');

  assert.ok(launcher.includes("path.join(packaged.resourcesDir, 'app.asar')"), 'the packaged app.asar must exist');
  assert.ok(launcher.includes('window.openBot'), 'the real preload bridge must be present');
  assert.ok(launcher.includes('rootMounted'), 'the renderer root must mount');
  assert.ok(launcher.includes('preloadBridge'), 'the context-isolated preload bridge must be exercised');
  assert.ok(launcher.includes('getBrowserEgressStatus'), 'the read-only Browser egress status IPC must be exercised');
  assert.ok(launcher.includes('browserStatus?.available, false'), 'Browser must remain fail-closed without native egress containment');
  assert.ok(launcher.includes('browser-egress-section'), 'the packaged Security UI must expose the Browser egress card');
  assert.ok(launcher.includes('data-section="vault"'), 'the packaged Security UI must expose the Vault section');
  assert.ok(launcher.includes('memory-workspace [role="tablist"]'), 'the packaged Memory workspace must mount');
  assert.ok(launcher.includes('Input.dispatchKeyEvent'), 'Memory keyboard navigation must use real CDP keyboard input');
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
    assert.ok(launcher.includes(key), 'the packaged Memory tablist must exercise ' + key);
  }
  assert.ok(launcher.includes('signalPackagedApp'), 'packaged child processes must be cleaned up');
  assert.ok(launcher.includes("execFileSync('taskkill'"), 'Windows cleanup must terminate the Electron process tree');
  assert.ok(launcher.includes("'/T'") && launcher.includes("'/F'"), 'Windows cleanup must use taskkill tree/force flags');
  assert.ok(launcher.includes('timeout: 10_000') && launcher.includes('windowsHide: true'), 'Windows process-tree cleanup must be bounded and hidden');
  assert.ok(launcher.includes('maxRetries: 20') && launcher.includes('retryDelay: 250'), 'temporary profile cleanup must retry transient Windows file locks');
  assert.ok(portHelper.includes('DevToolsActivePort'));
  assert.ok(portHelper.includes('EBUSY'));
  assert.ok(builder.includes('executableName: open-bot'));
});
