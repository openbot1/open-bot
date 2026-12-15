import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rendererFiles = [
  'tests/automations-composio-v083-renderer.test.mjs',
  'tests/crash-reports-v086-renderer.test.mjs',
  'tests/github-pat-revalidate-e2e-v071.test.mjs',
  'tests/tts-v081-renderer.test.mjs',
  'tests/group-view-v073-renderer.test.mjs',
  'tests/plan-diff-v079-renderer.test.mjs',
  'tests/team-portable-v080-renderer.test.mjs',
  'tests/tts-voice-v082-renderer.test.mjs',
  'tests/group-status-v079-renderer.test.mjs',
  'tests/bot-description-v077-renderer.test.mjs',
  'tests/model-picker-v090b-renderer.test.mjs',
  'tests/notifications-v087c-renderer.test.mjs',
  'tests/computers-v090c-renderer.test.mjs',
  'tests/memory-ui-v095d4.test.mjs',
  'tests/media-keys-v095d2-renderer.test.mjs',
  'tests/group-view-attachments-v094-renderer.test.mjs',
  'tests/canvas-view-v086c-renderer.test.mjs',
  'tests/ui-planning-v096-renderer.test.mjs',
  'tests/tts-stop-v083-renderer.test.mjs',
  'tests/sidebar-collapse-v079-renderer.test.mjs',
  'tests/template-plugin-modal-v070.test.mjs',
  'tests/automations-seed-samples-v074-renderer.test.mjs',
  'tests/settings-loading-v069c-renderer.test.mjs',
  'tests/connected-apps-v067b-renderer.test.mjs',
  'tests/plugin-marketplace-ui-v094a.test.mjs',
  'tests/mcp-marketplace-view-v068c-renderer.test.mjs',
  'tests/tasks-badge-marketplace-preview-v077-renderer.test.mjs',
  'tests/settings-loading-v068c-renderer.test.mjs',
];

const fullAppFiles = [
  'tests/skills-view-v066b-smoke.test.mjs',
  'tests/settings-ui4-smoke.test.mjs',
  'tests/threads-ui5-smoke.test.mjs',
  'tests/ui-13-smoke.test.mjs',
  'tests/ui-markdown-stop-smoke-v059.test.mjs',
  'tests/confirm-modal-automations-smoke.test.mjs',
  'tests/automations-runs-changed-smoke-v066.test.mjs',
  'tests/vision-renderer-smoke.test.mjs',
  'tests/mcp-marketplace-view-v068a-http-smoke.test.mjs',
  'tests/vault-confirm-l5-click.test.mjs',
  'tests/connected-apps-v067b-smoke.test.mjs',
  'tests/mcp-marketplace-view-v067a-smoke.test.mjs',
];

const scriptFiles = [
  'scripts/smoke-eventlog-v092b.mjs',
  'scripts/smoke-eventlog-v093b.mjs',
];

const multiInstanceFiles = [
  'tests/ui-13-verify-smoke.test.mjs',
];

test('Event Log smoke scripts use Chromium-assigned ports in their dedicated user-data directory', () => {
  for (const relativePath of scriptFiles) {
    const source = fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
    assert.match(source, /--remote-debugging-port=0/, relativePath);
    assert.match(source, /--user-data-dir=\$\{USER_DATA\}/, relativePath);
    assert.match(source, /readDevToolsPort\(userDataDir\)/, relativePath);
    assert.match(source, /waitForDevToolsPort\(USER_DATA/, relativePath);
    assert.doesNotMatch(source, /DEBUG_PORT|process\.pid %/, relativePath);
  }
});

test('multi-instance UI verification uses one Chromium-assigned port per isolated profile', () => {
  for (const relativePath of multiInstanceFiles) {
    const source = fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
    assert.match(source, /--remote-debugging-port=0/, relativePath);
    assert.match(source, /--user-data-dir=\$\{this\.cdpUserDataDir\}/, relativePath);
    assert.match(source, /readDevToolsPort\(this\.cdpUserDataDir\)/, relativePath);
    assert.ok(source.indexOf('this.xdgDir = fs.mkdtempSync') < source.indexOf("this.cdpUserDataDir = path.join(this.xdgDir, 'electron-profile')"), 'each instance profile must derive from its own XDG directory', relativePath);
    assert.doesNotMatch(source, /this\.cdpPort|process\.pid %/, relativePath);
  }
});

const dedicatedProfileFiles = [
  'tests/github-pat-revalidate-e2e-v071.test.mjs',
];

test('dedicated renderer profiles use Chromium-assigned CDP ports', () => {
  for (const relativePath of dedicatedProfileFiles) {
    const source = fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
    assert.match(source, /--remote-debugging-port=0/, relativePath);
    assert.match(source, /--user-data-dir=\$\{cdpUserDataDir\}/, relativePath);
    assert.match(source, /readDevToolsPort\(cdpUserDataDir\)/, relativePath);
    assert.match(source, /const cdpUserDataDir = fs\.mkdtempSync/, relativePath);
    assert.doesNotMatch(source, /CDP_PORT|process\.pid %/, relativePath);
  }
});

test('full-app Electron smokes use Chromium-assigned CDP ports and isolated user-data profiles', () => {
  for (const relativePath of fullAppFiles) {
    const source = fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
    assert.match(source, /--remote-debugging-port=0/, relativePath);
    assert.match(source, /--user-data-dir=\$\{cdpUserDataDir\}/, relativePath);
    assert.match(source, /readDevToolsPort\(cdpUserDataDir\)/, relativePath);
    assert.ok(source.indexOf('xdgDir = fs.mkdtempSync') < source.indexOf("cdpUserDataDir = path.join(xdgDir, 'electron-profile')"), 'CDP profile must be derived from the isolated XDG directory', relativePath);
    assert.doesNotMatch(source, /CDP_PORT/, relativePath);
  }
});

test('affected Electron renderer smokes use Chromium-owned CDP ports and isolated profiles', () => {
  for (const relativePath of rendererFiles) {
    const source = fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
    assert.match(source, /--remote-debugging-port=0/, relativePath);
    assert.match(source, /--user-data-dir=\$\{cdpUserDataDir\}/, relativePath);
    assert.match(source, /readDevToolsPort\(cdpUserDataDir\)/, relativePath);
    assert.ok(source.indexOf('const tmpDir =') < source.indexOf("const cdpUserDataDir = path.join(tmpDir, 'electron-profile');"), 'profile path must be initialized after tmpDir', relativePath);
    assert.doesNotMatch(source, /CDP_PORT|reserveCdpPort|getAvailableCdpPort/, relativePath);
  }
});
