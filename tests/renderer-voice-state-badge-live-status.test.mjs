import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/VoiceStateBadge.tsx'),
  'utf8',
);

test('VoiceStateBadge announces changing call state and degraded mode politely', () => {
  const statusStart = source.indexOf('role="status"');
  const stateText = source.indexOf('t(STATE_KEYS[callState])');
  const voiceText = source.indexOf("t('voice.v6.currentVoice'");
  const degradedText = source.indexOf("t('voice.v6.networkDegraded'");
  const statusClose = source.indexOf('\n      </div>\n      {showSwitcher && (', degradedText);
  const selectLabel = source.indexOf('htmlFor="voice-v6-switch"');

  assert.notEqual(statusStart, -1, 'voice state must be exposed as a status');
  assert.ok(source.indexOf('aria-live="polite"', statusStart) > statusStart,
    'state updates must use polite live announcements');
  assert.ok(source.indexOf('aria-atomic="true"', statusStart) > statusStart,
    'the state and its context must be announced as one update');
  assert.ok(stateText > statusStart, 'call state text must be inside the live region');
  assert.ok(voiceText > stateText, 'current voice context must be inside the live region');
  assert.ok(degradedText > voiceText, 'network degradation must be announced with the state');
  assert.ok(statusClose > degradedText, 'the live region must close after all status text');
  assert.ok(selectLabel > statusClose, 'the interactive voice selector must remain outside the live region');
});

test('VoiceStateBadge keeps the decorative state dot hidden from assistive technology', () => {
  assert.match(source, /<span\s+aria-hidden="true"\s+style=\{\{/,
    'the color-only state dot must remain decorative');
});
