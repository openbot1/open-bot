import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/CodingV15Panel.tsx', import.meta.url),
  'utf8',
);

test('Coding V15 tabs use a single roving tab stop and label the panel', () => {
  assert.match(source, /role="tablist" aria-label=\{t\('codingV15\.title'\)\}/);
  assert.match(source, /tabIndex=\{tab === name \? 0 : -1\}/);
  assert.match(source, /aria-controls="coding-v15-tabpanel"/);
  assert.match(source, /role="tabpanel"/);
  const tick = String.fromCharCode(96);
  assert.ok(source.includes('id={' + tick + 'coding-v15-tab-' + '$' + '{name}' + tick + '}'));
  assert.ok(source.includes('aria-labelledby={' + tick + 'coding-v15-tab-' + '$' + '{tab}' + tick + '}'));
});

test('Coding V15 tabs support ArrowLeft/ArrowRight wraparound and Home/End', () => {
  assert.match(source, /case 'ArrowRight':[\s\S]*?nextIndex = \(currentIndex \+ 1\) % CODING_V15_TABS\.length/);
  assert.match(source, /case 'ArrowLeft':[\s\S]*?nextIndex = \(currentIndex - 1 \+ CODING_V15_TABS\.length\) % CODING_V15_TABS\.length/);
  assert.match(source, /case 'Home':[\s\S]*?nextIndex = 0/);
  assert.match(source, /case 'End':[\s\S]*?nextIndex = CODING_V15_TABS\.length - 1/);
  assert.match(source, /tabButtons\?\.\[nextIndex\]\?\.focus\(\)/);
  assert.match(source, /setTab\(CODING_V15_TABS\[nextIndex\]\)/);
});
