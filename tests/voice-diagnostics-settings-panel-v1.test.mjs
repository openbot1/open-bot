import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PANEL = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/VoiceDiagnosticsPanel.tsx'),
  'utf8',
);
const TAB = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/SettingsBotModelTab.tsx'),
  'utf8',
);

test('Voice diagnostics is mounted alongside provider settings without changing provider forms', () => {
  assert.match(TAB, /import VoiceDiagnosticsPanel from '\.\/VoiceDiagnosticsPanel'/);
  assert.match(TAB, /<VoiceDiagnosticsPanel t=\{t\} \/>/);
  assert.match(TAB, /PROVIDER_META\.filter/);
});

test('local voice diagnostics are requested only by an explicit user action', () => {
  assert.match(PANEL, /data-testid="voice-diagnostics-refresh"/);
  assert.match(PANEL, /onClick=\{\(\) => void refreshLocalStatus\(\)\}/);
  assert.match(PANEL, /voiceRealtimeKeyStatus\(\)/);
  const mountEffect = PANEL.slice(PANEL.indexOf('useEffect(() => {'), PANEL.indexOf('const refreshLocalStatus'));
  assert.doesNotMatch(mountEffect, /voiceRealtimeKeyStatus\(/);
});

test('the Gemini connector/network readiness probe is a separate explicit action', () => {
  assert.match(PANEL, /data-testid="voice-diagnostics-gemini-check"/);
  assert.match(PANEL, /onClick=\{\(\) => void checkGeminiLive\(\)\}/);
  assert.match(PANEL, /voiceGeminiLiveReadiness\(\)/);
  assert.match(PANEL, /can take up to 30 seconds|voiceDiagnostics\.liveProbeHint/);
  const mountEffect = PANEL.slice(PANEL.indexOf('useEffect(() => {'), PANEL.indexOf('const refreshLocalStatus'));
  assert.doesNotMatch(mountEffect, /voiceGeminiLiveReadiness\(/);
});

test('late IPC results are ignored after unmount or a newer request', () => {
  assert.match(PANEL, /mountedRef\.current = false;[\s\S]*localRequestRef\.current \+= 1;[\s\S]*geminiRequestRef\.current \+= 1;/);
  assert.match(PANEL, /localRequestRef\.current !== requestId/);
  assert.match(PANEL, /geminiRequestRef\.current !== requestId/);
});

test('the panel displays readiness metadata only, never provider secrets or local file paths', () => {
  assert.match(PANEL, /decision\.mode === 'live'/);
  assert.match(PANEL, /decision\.source/);
  assert.match(PANEL, /report\.localStt\?\.available/);
  assert.doesNotMatch(PANEL, /decision\.apiKey|decision\.key\b|binaryPath|modelPath/);
  assert.match(PANEL, /role="alert"/);
});
