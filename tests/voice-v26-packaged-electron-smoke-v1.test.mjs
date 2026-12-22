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
    'data-testid=voice-v26-workspace',
    'data-testid="voice-status-panel-v26"',
    'data-testid=voice-v26-empty',
    'window.openBot?.voiceV26List',
    'data-testid="voice-v26-simulation-disclosure"',
    'empty host state must never be silently replaced by demo data',
    'renderer must not receive a Voice v26 start/control API',
  ]) {
    assert.ok(verifier.includes(fragment), 'missing Voice v26 packaged acceptance: ' + fragment);
  }
  assert.ok(verifier.includes('signalPackagedApp'), 'packaged process cleanup must remain in place');
  assert.ok(verifier.includes('rmSync(userDataDir, { recursive: true, force: true'),
    'packaged Voice profile must be removed on pass and failure');
});

test('packaged Voice v26 verifies a populated coordinator session through the existing Harness run-tool path', () => {
  const verifier = read('scripts/ci/verify-packaged-electron.mjs');
  for (const fragment of [
    'createHarnessRoutine',
    'runHarnessRoutineNow',
    'listHarnessRoutineRuns',
    'deleteHarnessRoutine',
    'listBotTools',
    'voice_v26_session',
    'voice_v26_status',
    "action: 'open'",
    "action: 'turn-latency'",
    "action: 'feed-level'",
    "action: 'close'",
    'voiceV26List()',
    'data-testid=voice-v26-latency-meter',
    'data-testid=voice-v26-audio-meter',
    'aria-valuenow',
    'overBudget',
    'deleteBot',
    'coordinator-backed synthetic session',
  ]) {
    assert.ok(verifier.includes(fragment), 'missing populated Voice v26 packaged acceptance: ' + fragment);
  }
  assert.match(verifier, /maxAttempts: 1/);
  assert.match(verifier, /finally\s*\{[\s\S]*deleteHarnessRoutine/);
  assert.match(verifier, /if \(createdSmokeBot && smokeBotId\)[\s\S]*deleteBot/);
  assert.doesNotMatch(verifier, /window\.openBot\.voiceV26(?:Start|Stop)\s*\(/);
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
test('all six Voice v26 locales disclose local simulation, no microphone and no live provider', () => {
  const markers = {
    en: ['local simulation', 'microphone', 'live provider'],
    es: ['simulación local', 'micrófono', 'proveedor en vivo'],
    fr: ['simulation locale', 'microphone', 'fournisseur en direct'],
    ja: ['ローカルシミュレーション', 'マイク', 'ライブプロバイダー'],
    vi: ['mô phỏng cục bộ', 'microphone', 'nhà cung cấp thời gian thực'],
    zh: ['本地模拟遥测', '麦克风', '实时服务提供商'],
  };
  for (const [locale, required] of Object.entries(markers)) {
    const translations = JSON.parse(read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`));
    const disclosure = translations['voice.v26.panel.hostStatus'];
    assert.equal(typeof disclosure, 'string', locale + ' must have a localized host disclosure');
    for (const marker of required) {
      assert.ok(disclosure.toLowerCase().includes(marker.toLowerCase()),
        locale + ' disclosure must communicate: ' + marker);
    }
  }
});

test('packaged Voice v26 captures real empty and populated desktop/mobile views and uploads them per OS', () => {
  const verifier = read('scripts/ci/verify-packaged-electron.mjs');
  const workflow = read('.github/workflows/packaged-electron-runtime-smoke.yml');
  for (const state of ['empty', 'populated']) {
    for (const viewport of ['desktop', 'mobile']) {
      assert.ok(verifier.includes("captureVoiceEvidence('" + state + "', '" + viewport + "'"),
        'packaged Voice verifier must capture ' + state + ' ' + viewport);
      assert.ok(workflow.includes('artifacts/packaged-ui/voice-v26-' + state + '-' + viewport + '-${{ matrix.platform }}.png'),
        'packaged workflow must upload ' + state + ' ' + viewport + ' for every OS');
    }
  }
  assert.ok(verifier.includes("sendCommand('Page.captureScreenshot'"));
  assert.ok(verifier.includes("Buffer.from(screenshot.data, 'base64')"));
  assert.ok(workflow.includes('name: packaged-voice-v26-${{ matrix.platform }}'));
  assert.ok(workflow.includes('if-no-files-found: error'));
  assert.ok(workflow.includes('retention-days: 14'));
});

test('packaged Voice screenshots receive raw CDP Page.captureScreenshot bytes without changing Runtime.evaluate values', () => {
  const verifier = read('scripts/ci/verify-packaged-electron.mjs');
  assert.ok(verifier.includes('else if (item.rawResult) item.resolve(message.result ?? {});'),
    'CDP command mode must return the complete protocol result object');
  assert.ok(verifier.includes('pending.set(id, { resolve, reject, timer, rawResult: true });'),
    'sendCommand must request raw CDP results');
  assert.ok(verifier.includes('else item.resolve(message.result?.result?.value);'),
    'renderer evaluate must continue returning Runtime.evaluate by-value payloads');
  assert.ok(verifier.includes("sendCommand('Page.captureScreenshot'"));
  assert.ok(verifier.includes("typeof screenshot?.data === 'string' && screenshot.data.length > 0"),
    'packaged Voice visual evidence must still require actual screenshot bytes');
});
