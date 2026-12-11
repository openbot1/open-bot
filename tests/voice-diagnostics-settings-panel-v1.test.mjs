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
const LOCALES = path.join(REPO, 'apps/desktop/src/renderer/i18n/locales');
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

test('all six supported locales include the complete Voice diagnostics copy', () => {
  const required = [
    'title', 'intro', 'refresh', 'checking', 'liveCheck', 'liveChecking',
    'liveProbeHint', 'notRun', 'providersHeading', 'providerLive', 'providerMock',
    'localSttHeading', 'sttReady', 'sttMissing', 'nextStepProvider', 'nextStepStt', 'nextStepMeasure', 'localError',
    'liveError', 'unavailable', 'geminiHeading', 'geminiReady', 'geminiNotReady',
  ].map((key) => `voiceDiagnostics.${key}`);
  for (const locale of ['vi', 'en', 'zh', 'ja', 'es', 'fr']) {
    const dictionary = JSON.parse(readFileSync(path.join(LOCALES, `${locale}.json`), 'utf8'));
    for (const key of required) assert.equal(typeof dictionary[key], 'string', `${locale} is missing ${key}`);
  }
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
  assert.match(PANEL, /typeof next\.liveReady === 'boolean'/);
  assert.ok(PANEL.includes("t('voiceDiagnostics.geminiReady')"));
  assert.ok(PANEL.includes("t('voiceDiagnostics.geminiNotReady')"));
  assert.doesNotMatch(PANEL, /gemini\.detail/);
  assert.doesNotMatch(PANEL, /decision\.apiKey|decision\.key\b|binaryPath|modelPath/);
  assert.match(PANEL, /role="alert"/);
});

test('a local refresh invalidates an older Gemini check but preserves a later concurrent result', () => {
  const localStart = PANEL.indexOf('const refreshLocalStatus = async () => {');
  const geminiStart = PANEL.indexOf('const checkGeminiLive = async () => {');
  assert.ok(localStart >= 0 && geminiStart > localStart, 'expected both explicit diagnostic actions');
  const localAction = PANEL.slice(localStart, geminiStart);
  assert.match(localAction, /geminiRequestRef\\.current \\+= 1/);
  assert.match(localAction, /setGeminiBusy\\(false\\)/);
  const afterLocalResult = localAction.slice(localAction.indexOf('setReport(next);'));
  assert.doesNotMatch(afterLocalResult, /setGemini\\(null\\)/);
});
