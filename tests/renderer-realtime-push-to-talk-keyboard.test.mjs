import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/RealtimeVoicePanel.tsx'),
  'utf8',
);

function pushToTalkButton() {
  const start = SOURCE.indexOf('data-testid="realtime-talk"');
  assert.notEqual(start, -1, 'push-to-talk control remains present');
  const end = SOURCE.indexOf('\n          </button>', start);
  assert.notEqual(end, -1, 'push-to-talk control remains closed');
  return SOURCE.slice(start, end);
}

test('push-to-talk supports press-and-hold with Space and Enter', () => {
  const button = pushToTalkButton();
  assert.match(button, /onKeyDown=\{\(event\) => \{/);
  assert.match(button, /event\.key !== ' ' && event\.key !== 'Enter'/);
  assert.match(button, /event\.preventDefault\(\)/);
  assert.match(button, /if \(!event\.repeat\) onTalkHold\(true\)/);
  assert.match(button, /onKeyUp=\{\(event\) => \{/);
  assert.match(button, /onTalkHold\(false\)/);
  assert.match(button, /onBlur=\{\(\) => onTalkHold\(false\)\}/);
});

test('keyboard support preserves mouse and touch press/release behavior', () => {
  const button = pushToTalkButton();
  assert.match(button, /onMouseDown=\{\(\) => onTalkHold\(true\)\}/);
  assert.match(button, /onMouseUp=\{\(\) => onTalkHold\(false\)\}/);
  assert.match(button, /onMouseLeave=/);
  assert.match(button, /onTouchStart=\{\(\) => onTalkHold\(true\)\}/);
  assert.match(button, /onTouchEnd=\{\(\) => onTalkHold\(false\)\}/);
  assert.match(button, /onTouchCancel=\{\(\) => onTalkHold\(false\)\}/);
});
