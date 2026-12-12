import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const html = readFileSync(
  new URL('../apps/desktop/src/renderer/index.html', import.meta.url),
  'utf8',
);
const css = readFileSync(
  new URL('../apps/desktop/src/renderer/forced-colors.css', import.meta.url),
  'utf8',
);

function forcedColorsBlock(source) {
  const marker = /@media\\s*\\(forced-colors:\\s*active\\)/;
  const match = marker.exec(source);
  assert.ok(match, 'renderer must provide a Windows forced-colors policy');
  const open = source.indexOf('{', match.index);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  assert.fail('forced-colors media query must close');
}

const policy = forcedColorsBlock(css);

test('desktop renderer loads the dedicated forced-colors stylesheet with a relative asset path', () => {
  assert.match(
    html,
    /<link\\s+rel="stylesheet"\\s+href="\\.\\/forced-colors\\.css"\\s*\\/>/,
  );
});

test('forced-colors policy uses system palette tokens for surfaces and native controls', () => {
  for (const token of [
    'Canvas',
    'CanvasText',
    'ButtonFace',
    'ButtonText',
    'Field',
    'FieldText',
    'GrayText',
  ]) {
    assert.ok(policy.includes(token), `forced-colors policy must use ${token}`);
  }
  assert.match(policy, /input,\\s*textarea,\\s*select\\s*\\{/);
  assert.match(policy, /\\.btn:disabled\\s*\\{/);
});

test('forced-colors policy preserves focus, links and non-colour selection cues', () => {
  assert.match(policy, /button:focus-visible[\\s\\S]*?outline:\\s*2px solid Highlight/);
  assert.match(policy, /a\\[href\\][\\s\\S]*?color:\\s*LinkText/);
  assert.match(policy, /\\.bot-item\\.active[\\s\\S]*?outline:\\s*2px solid Highlight/);
  assert.match(policy, /\\.badge\\s*\\{[^}]*border:\\s*1px solid currentColor/);
});

test('forced-colors policy does not opt out of operating-system color adjustment or hard-code colors', () => {
  assert.doesNotMatch(policy, /forced-color-adjust\\s*:\\s*none/i);
  assert.doesNotMatch(policy, /#[0-9a-f]{3,8}\\b|rgba?\\s*\\(|hsla?\\s*\\(/i);
});
