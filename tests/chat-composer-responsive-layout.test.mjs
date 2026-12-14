import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(
  new URL('../apps/desktop/src/renderer/styles.css', import.meta.url),
  'utf8',
);

test('Chat composer can wrap actions instead of shrinking the input indefinitely', () => {
  assert.match(css, /\.chat-input\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(css, /\.chat-input \.composer-box\s*\{[^}]*min-width:\s*0/);
  assert.match(css, /\.chat-input > \.btn\s*\{[^}]*flex:\s*0 0 auto;[\s\S]*?min-height:\s*44px/);
});

test('narrow Chat windows keep a full-width composer above its action row', () => {
  assert.match(
    css,
    /@media \(max-width:\s*720px\)[\s\S]*?\.chat-input\s*\{[^}]*justify-content:\s*flex-end;[\s\S]*?align-items:\s*stretch;/,
  );
  assert.match(
    css,
    /@media \(max-width:\s*720px\)[\s\S]*?\.chat-input \.composer-box\s*\{[^}]*flex:\s*1 1 100%;[\s\S]*?min-width:\s*0;/,
  );
  assert.match(
    css,
    /@media \(max-width:\s*720px\)[\s\S]*?\.chat-input > \.btn\s*\{[^}]*min-height:\s*44px;/,
  );
});

test('composer action buttons retain a visible keyboard focus indicator', () => {
  assert.match(
    css,
    /\.chat-input > \.btn:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\);[\s\S]*?outline-offset:\s*2px;/,
  );
});
