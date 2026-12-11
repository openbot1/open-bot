import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VoiceSessionPanel.tsx', import.meta.url),
  'utf8',
);

test('Voice V11 disclosure button exposes its current expanded state', () => {
  const trigger = source.match(
    /<button\\b[^>]*aria-expanded=\\{showV11Panel\\}[^>]*>[\\s\\S]*?t\\('voicePanelV11\\.title'\\)[\\s\\S]*?<\\/button>/,
  );
  assert.ok(trigger, 'the Voice V11 trigger must bind aria-expanded to showV11Panel');
  assert.match(trigger[0], /setShowV11Panel/);
  assert.match(source, /\\{showV11Panel && <VoicePanelV11 \\/>}/);
});
