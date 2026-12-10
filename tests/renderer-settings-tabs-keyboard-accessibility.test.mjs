import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/SettingsTabBar.tsx', import.meta.url),
  'utf8',
);

test('settings tabs use roving focus with one tab stop', () => {
  assert.match(source, /tabIndex=\{activeTab === tab\.id \? 0 : -1\}/);
  assert.match(source, /role="tablist" aria-label=\{t\('settings\.title'\)\}/);
  assert.match(source, /role="tab"/);
});

test('settings tabs support arrow keys and Home/End with wraparound', () => {
  assert.match(source, /case 'ArrowRight':[\s\S]*?\(currentIndex \+ 1\) % tabs\.length/);
  assert.match(source, /case 'ArrowLeft':[\s\S]*?\(currentIndex - 1 \+ tabs\.length\) % tabs\.length/);
  assert.match(source, /case 'Home':[\s\S]*?nextIndex = 0/);
  assert.match(source, /case 'End':[\s\S]*?nextIndex = tabs\.length - 1/);
  assert.match(source, /tabButtons\?\.\[nextIndex\]\?\.focus\(\)/);
});
