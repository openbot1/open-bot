import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VoiceSessionPanel.tsx', import.meta.url),
  'utf8',
);

test('Voice V11 disclosure button exposes its current expanded state', () => {
  const marker = 'aria-expanded={showV11Panel}';
  const markerIndex = source.indexOf(marker);
  assert.notEqual(markerIndex, -1, 'the Voice V11 trigger must expose aria-expanded');

  const buttonStart = source.lastIndexOf('<button', markerIndex);
  const buttonEnd = source.indexOf('</button>', markerIndex);
  assert.ok(buttonStart !== -1 && buttonEnd !== -1, 'the expanded-state marker belongs to a button');
  const trigger = source.slice(buttonStart, buttonEnd);

  assert.ok(trigger.includes('setShowV11Panel'), 'the expanded button keeps its toggle handler');
  assert.ok(trigger.includes("t('voicePanelV11.title')"), 'the expanded button keeps its label');
  assert.ok(source.includes('{showV11Panel && <VoicePanelV11 />}'));
});
