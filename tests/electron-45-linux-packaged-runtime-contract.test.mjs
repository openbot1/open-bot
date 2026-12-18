import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('unpacked desktop package smoke covers Linux, Windows and macOS launch locations', () => {
  const script = read('scripts/ci/verify-linux-packaged-electron.mjs');
  const workflow = read('.github/workflows/linux-packaged-runtime-smoke.yml');
  assert.match(script, /platform === 'linux'/);
  assert.match(script, /platform === 'win32'/);
  assert.match(script, /platform === 'darwin'/);
  assert.match(script, /open-bot\.exe/);
  assert.ok(script.includes("path.join(contentsDir, 'MacOS', 'open-bot')"));
  assert.ok(script.includes("path.join(contentsDir, 'Resources')"));
  assert.match(workflow, /runner: ubuntu-latest[\s\S]*?platform: linux/);
  assert.match(workflow, /runner: windows-latest[\s\S]*?platform: win32/);
  assert.match(workflow, /runner: macos-latest[\s\S]*?platform: darwin/);
});

test('packaged runtime smoke verifies the combined Electron 45 dependency lock before packaging', () => {
  const workflow = read('.github/workflows/linux-packaged-runtime-smoke.yml');
  assert.ok(workflow.includes('Verify combined Electron 45 patched dependency lock'));
  assert.ok(workflow.includes("lock.packages['node_modules/vite'].version, '6.4.6'"));
  assert.ok(workflow.includes("lock.packages['node_modules/xlsx'].version, '0.20.3'"));
  assert.ok(workflow.includes("lock.packages['node_modules/cross-spawn'].version, '7.1.2'"));
});

test('unsigned cross-platform smoke uses explicit signing opt-outs and never publishes', () => {
  const workflow = read('.github/workflows/linux-packaged-runtime-smoke.yml');
  assert.match(workflow, /permissions:\s*\n\s*contents: read/);
  assert.match(workflow, /--publish never/);
  assert.match(workflow, /--config\.win\.forceCodeSigning=false/);
  assert.match(workflow, /--config\.mac\.forceCodeSigning=false/);
  assert.match(workflow, /--config\.mac\.notarize=false/);
  assert.match(workflow, /CSC_IDENTITY_AUTO_DISCOVERY: "false"/);
  assert.doesNotMatch(workflow, /upload-artifact|contents: write|GH_TOKEN|GITHUB_RELEASE_TOKEN/);
  assert.match(scriptSource(), /preloadBridge: Boolean\(window\.openBot/);
});

function scriptSource() {
  return read('scripts/ci/verify-linux-packaged-electron.mjs');
}

test('Bot description renderer smoke uses an OS-assigned CDP port with child diagnostics', () => {
  const source = read('tests/bot-description-v077-renderer.test.mjs');
  assert.ok(source.includes("import { CDP_DEADLINE_MS } from './cdp-deadline.mjs';"));
  assert.ok(source.includes("const userDataDir = path.join(tmpDir, 'profile')"));
  assert.ok(source.includes("contents = fs.readFileSync(path.join(userDataDir, 'DevToolsActivePort'), 'utf8')"));
  assert.ok(source.includes("'--remote-debugging-port=0'"));
  assert.ok(source.includes("`--user-data-dir=${userDataDir}`"));
  assert.ok(source.includes("childStderr = (childStderr + chunk.toString('utf8')).slice(-12_000)"));
  assert.ok(source.includes("if (childExit) break"));
  assert.ok(source.includes("childExit=${JSON.stringify(childExit)}"));
  assert.doesNotMatch(source, /CDP_PORT|process\.pid\s*%\s*200/);
});

test('packaged smoke reports Electron signal exits instead of waiting for the full page deadline', () => {
  const script = read('scripts/ci/verify-linux-packaged-electron.mjs');
  assert.match(script, /if \(child\.exitCode !== null \|\| child\.signalCode !== null\) \{/);
  assert.ok(script.includes('const exitReason = child.exitCode !== null'));
  assert.ok(script.includes('`signal ${child.signalCode}`'));
  assert.ok(script.includes('Packaged Electron exited early with ${exitReason}'));
});

test('packaged-runtime smoke pins all external workflow actions to immutable commit SHAs', () => {
  const workflow = read('.github/workflows/linux-packaged-runtime-smoke.yml');
  const uses = workflow
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('uses: '))
    .map((line) => line.slice(6).split(' #')[0]);
  assert.ok(uses.includes('actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803'));
  assert.ok(uses.includes('actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38'));
  for (const actionRef of uses) {
    const separator = actionRef.lastIndexOf('@');
    assert.ok(separator > 0, `action ref must include a SHA: ${actionRef}`);
    assert.equal(/^[a-f0-9]{40}$/i.test(actionRef.slice(separator + 1)), true, `mutable action ref: ${actionRef}`);
  }
});

test('packaged-runtime smoke covers the consolidated Electron 45 branch and targeted desktop PR changes', () => {
  const workflow = read('.github/workflows/linux-packaged-runtime-smoke.yml');
  const triggerBlock = workflow.slice(0, workflow.indexOf('jobs:'));
  assert.ok(triggerBlock.includes('      - security/electron45-aggregate-restacked-on-611-final-20261217'));
  assert.ok(!triggerBlock.includes('security/electron-45-combined-dependency-stack-20261217'));
  assert.ok(!triggerBlock.includes('security/electron-builder-minimatch-11-scoped-override-on-603-20261217'));
  assert.ok(triggerBlock.includes('pull_request:'), 'packaged app launch must be validated for desktop dependency and runtime changes');
  for (const path of ['apps/desktop/**', 'package.json', 'package-lock.json',
    'scripts/ci/verify-linux-packaged-electron.mjs', '.github/workflows/linux-packaged-runtime-smoke.yml']) {
    assert.ok(triggerBlock.includes(path), 'packaged smoke must be limited to relevant paths: ' + path);
  }
});
