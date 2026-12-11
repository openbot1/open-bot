import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/CallView.tsx'),
  'utf8',
);

test('dedicated call landmark name identifies the same bot as its visible heading', () => {
  const label = "aria-label={t('voice.callTitle', { name: botName })}";
  assert.ok(SOURCE.includes(label), 'landmark accessible name must include the active bot name');
  assert.ok(SOURCE.includes("{t('voice.callTitle', { name: botName })}"), 'visible heading retains the same localized bot-specific title');
  assert.equal(SOURCE.includes("aria-label={t('voice.callTitle')}"), false, 'generic landmark name must not hide the call target');
});

test('call landmark name fix does not alter status, transcript, or call-control contracts', () => {
  assert.ok(SOURCE.includes('data-testid="call-status"'));
  assert.ok(SOURCE.includes('data-testid="call-transcript"'));
  assert.ok(SOURCE.includes('data-testid="call-end"'));
  assert.ok(SOURCE.includes("voiceSurfaceRegister(botId, surface, 'call')"));
});
