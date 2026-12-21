import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(repo, path), 'utf8');

test('Voice v26 packaged runtime workflow is PR-only, read-only and covers all desktop OS targets', () => {
  const workflow = read('.github/workflows/packaged-electron-runtime-smoke.yml');
  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /permissions:\s+contents: read/);
  assert.match(workflow, /persist-credentials: false/);
  assert.match(workflow, /label: Linux[\s\S]*?runner: ubuntu-latest[\s\S]*?platform: linux/);
  assert.match(workflow, /label: Windows[\s\S]*?runner: windows-latest[\s\S]*?platform: win32/);
  assert.match(workflow, /label: macOS[\s\S]*?runner: macos-latest[\s\S]*?platform: darwin/);
  for (const command of ['npm run dist:linux', 'npm run dist:win', 'npm run dist:mac', 'verify-packaged-electron.mjs']) {
    assert.ok(workflow.includes(command), 'missing packaged command: ' + command);
  }
  assert.doesNotMatch(workflow, /workflow_dispatch|secrets\.|GH_TOKEN/);
  assert.match(workflow, /--publish never/);
});

test('packaged Electron verifier navigates into Voice v26 and checks a real host-backed empty state', () => {
  const verifier = read('scripts/ci/verify-packaged-electron.mjs');
  for (const fragment of [
    'data-nav-key="voice-sessions"',
    'data-testid="voice-v26-open"',
    'data-testid="voice-v26-workspace"',
    'data-testid="voice-status-panel-v26"',
    'data-testid="voice-v26-empty"',
    'window.openBot?.voiceV26List',
    'Local simulation telemetry only',
    'empty host state must never be silently replaced by demo data',
    'renderer must not receive a Voice v26 start/control API',
  ]) {
    assert.ok(verifier.includes(fragment), 'missing Voice v26 packaged acceptance: ' + fragment);
  }
  assert.ok(verifier.includes('signalPackagedApp'), 'packaged process cleanup must remain in place');
  assert.ok(verifier.includes('rmSync(userDataDir, { recursive: true, force: true'),
    'packaged Voice profile must be removed on pass and failure');
});

test('Voice v26 route exposes stable packaged-test selectors while keeping empty state accessible', () => {
  const sessionPanel = read('apps/desktop/src/renderer/components/VoiceSessionPanel.tsx');
  const workspace = read('apps/desktop/src/renderer/components/VoiceStatusWorkspaceV26.tsx');
  const statusPanel = read('apps/desktop/src/renderer/components/VoiceStatusPanelV26.tsx');
  assert.match(sessionPanel, /data-testid="voice-v26-open"/);
  assert.match(workspace, /data-testid="voice-v26-workspace"/);
  assert.match(workspace, /voice\.v26\.panel\.session/);
  assert.match(statusPanel, /data-testid="voice-v26-empty"[^>]*role="status"/);
});
