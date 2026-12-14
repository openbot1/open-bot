import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/styles.css', import.meta.url),
  'utf8',
);

test('Chat Workbench uses a bounded reading surface and distinct assistant/tool panels', () => {
  assert.match(styles, /\.chat-body\s*\{[^}]*scroll-padding-block:\s*24px/s);
  assert.match(styles, /\.msg\s*\{[^}]*max-width:\s*min\(860px,\s*84%\)/s);
  assert.match(styles, /\.msg\.assistant\s*\{[^}]*background:\s*var\(--bg-panel\)/s);
  assert.match(styles, /\.tool-card\s*\{[^}]*width:\s*min\(860px,\s*88%\)/s);
  assert.match(styles, /\.tool-card summary\s*\{[^}]*font-weight:\s*600/s);
});

test('Composer has a visible keyboard-focus state and keeps active-theme surfaces', () => {
  assert.match(styles, /\.composer-box\s*\{[^}]*background:\s*var\(--bg-chat\)/s);
  assert.match(styles, /\.composer-box:focus-within\s*\{[^}]*border-color:\s*var\(--accent\)/s);
  assert.match(styles, /\.composer-box:focus-within\s*\{[^}]*box-shadow:\s*0 0 0 3px color-mix\(in srgb, var\(--accent\) 12%, transparent\)/s);
  assert.doesNotMatch(styles, /rgba\(37,\s*99,\s*235,\s*0\.12\)/);
  assert.match(styles, /\.composer-box textarea:focus\s*\{[^}]*outline:\s*none/s);
  assert.match(styles, /\.chat-input > \.btn\s*\{[^}]*min-height:\s*44px/s);
});

test('Workbench polish retains narrow-window and reduced-motion accommodations', () => {
  assert.match(styles, /@media \(max-width:\s*900px\)[\s\S]*?\.chat-body\s*\{[^}]*padding:\s*22px 18px/s);
  assert.match(styles, /@media \(max-width:\s*720px\)[\s\S]*?\.msg\s*\{[^}]*max-width:\s*100%/s);
  assert.match(styles, /@media \(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.composer-box\s*\{[^}]*transition:\s*none/s);
});
