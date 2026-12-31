import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/BotForm.tsx', import.meta.url),
  'utf8',
);

test('BotForm color radio group uses one Tab stop at the checked color', () => {
  assert.match(source, /role="radiogroup"/);
  assert.match(source, /role="radio"/);
  assert.match(source, /aria-checked={color === c}/);
  assert.match(source, /tabIndex={color === c \? 0 : -1}/);
  assert.ok(source.includes('onClick={() => setColor(c)}'), 'pointer click remains available');
});

test('BotForm color radio group supports wrapping arrow keys and Home/End', () => {
  for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End']) {
    assert.ok(source.includes(`case '${key}':`), `${key} must move the checked radio`);
  }
  assert.match(source, /\(currentIndex \+ 1\) % BOT_COLORS\.length/);
  assert.match(source, /\(currentIndex - 1 \+ BOT_COLORS\.length\) % BOT_COLORS\.length/);
  assert.match(source, /event\.preventDefault\(\)/);
  assert.match(source, /setColor\(nextColor\)/);
  assert.match(source, /querySelectorAll<HTMLButtonElement>\('\[role="radio"\]'\)/);
  assert.match(source, /radios\?\.\[nextIndex\]\?\.focus\(\)/);
});

test('BotForm color picker remains a native button radio group without extra color state', () => {
  assert.match(source, /<button[\s\S]*?role="radio"/);
  assert.match(source, /style=\{\{ background: c \}\}/);
  assert.match(source, /data-color=\{c\}/);
  assert.match(source, /const \[color, setColor\] = useState\(botColor\(initial\?\.color\)\)/);
});
