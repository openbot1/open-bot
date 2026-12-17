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
  assert.match(script, /path\\.join\\(contentsDir, 'MacOS', 'open-bot'\\)/);
  assert.match(script, /Contents', 'Resources'/);
  assert.match(workflow, /runner: ubuntu-latest[\s\S]*?platform: linux/);
  assert.match(workflow, /runner: windows-latest[\s\S]*?platform: win32/);
  assert.match(workflow, /runner: macos-latest[\s\S]*?platform: darwin/);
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
