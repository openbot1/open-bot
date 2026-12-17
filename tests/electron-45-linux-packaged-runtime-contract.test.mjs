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
