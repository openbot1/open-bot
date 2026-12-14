import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/styles.css', import.meta.url),
  'utf8',
);

function paletteFor(selector) {
  const escapedSelector = selector.replace(/[.*+?^\u0024{}()|[\\]\\\\]/g, '\\$&');
  const selectorPattern = new RegExp(`(?:^|\\n)\\s*${escapedSelector}\\s*\\{`);
  const match = selectorPattern.exec(styles);
  assert.ok(match, `missing theme selector: ${selector}`);

  const openingBrace = match.index + match[0].lastIndexOf('{');
  let depth = 0;
  for (let index = openingBrace; index < styles.length; index += 1) {
    if (styles[index] === '{') depth += 1;
    if (styles[index] === '}') {
      depth -= 1;
      if (depth === 0) return styles.slice(openingBrace + 1, index);
    }
  }

  assert.fail(`unterminated theme block: ${selector}`);
}
function color(palette, token) {
  const match = palette.match(new RegExp(token + String.raw`:\s*(#[0-9a-fA-F]{6})`));
  assert.ok(match, `missing color token: ${token}`);
  return match[1];
}

function relativeLuminance(hex) {
  const channels = hex.slice(1).match(/.{2}/g).map((pair) => {
    const value = Number.parseInt(pair, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test('fenced code surfaces use semantic tokens rather than fixed dark-theme colors', () => {
  assert.match(styles, /\.md-code\s*\{[^}]*border:\s*1px solid var\(--md-code-border\)[^}]*background:\s*var\(--md-code-bg\)/);
  assert.match(styles, /\.md-code-head\s*\{[^}]*color:\s*var\(--md-code-muted\)[^}]*border-bottom:\s*1px solid var\(--md-code-border\)[^}]*background:\s*var\(--md-code-head-bg\)/);
  assert.match(styles, /\.md-code pre code\s*\{[^}]*color:\s*var\(--md-code-text\)/);
});

test('Light, System Dark and explicit Dark define complete code-block palettes', () => {
  const palettes = [
    paletteFor(':root'),
    paletteFor(':root:not\\(\\[data-theme\\]\\)'),
    paletteFor(':root\\[data-theme="dark"\\]'),
  ];

  for (const palette of palettes) {
    for (const token of [
      '--md-code-bg',
      '--md-code-head-bg',
      '--md-code-text',
      '--md-code-muted',
      '--md-code-border',
      '--md-code-keyword',
      '--md-code-string',
      '--md-code-comment',
      '--md-code-number',
      '--md-code-copy-text',
      '--md-code-copy-hover-bg',
      '--md-code-copy-hover-border',
      '--md-code-copy-hover-text',
    ]) {
      color(palette, token);
    }
  }
});

test('Paper theme has a warm code palette independent of Light and Dark', () => {
  const paper = paletteFor(':root\\[data-theme="paper"\\]');
  assert.equal(color(paper, '--md-code-bg'), '#f3ead8');
  assert.equal(color(paper, '--md-code-head-bg'), '#eadfc9');
  assert.equal(color(paper, '--md-code-text'), '#352b1e');
  assert.equal(color(paper, '--md-code-border'), '#d8c9ae');
});

test('syntax highlighting and the code-copy control follow the active palette', () => {
  assert.match(styles, /\.tok-kw\s*\{[^}]*color:\s*var\(--md-code-keyword\)/);
  assert.match(styles, /\.tok-str\s*\{[^}]*color:\s*var\(--md-code-string\)/);
  assert.match(styles, /\.tok-com\s*\{[^}]*color:\s*var\(--md-code-comment\)/);
  assert.match(styles, /\.tok-num\s*\{[^}]*color:\s*var\(--md-code-number\)/);
  assert.match(styles, /\.md-code-copy\s*\{[^}]*color:\s*var\(--md-code-copy-text\)/);
  assert.match(styles, /\.md-code-copy:hover,[\s\S]*?background:\s*var\(--md-code-copy-hover-bg\)/);
});

test('code text, syntax, header labels and copy controls meet WCAG AA contrast', () => {
  const palettes = [
    paletteFor(':root'),
    paletteFor(':root:not\\(\\[data-theme\\]\\)'),
    paletteFor(':root\\[data-theme="dark"\\]'),
    paletteFor(':root\\[data-theme="paper"\\]'),
  ];

  for (const palette of palettes) {
    const background = color(palette, '--md-code-bg');
    const headerBackground = color(palette, '--md-code-head-bg');
    for (const token of [
      '--md-code-text',
      '--md-code-keyword',
      '--md-code-string',
      '--md-code-comment',
      '--md-code-number',
    ]) {
      assert.ok(
        contrastRatio(color(palette, token), background) >= 4.5,
        `${token} must reach 4.5:1 against code surface`,
      );
    }
    for (const token of ['--md-code-muted', '--md-code-copy-text']) {
      assert.ok(
        contrastRatio(color(palette, token), headerBackground) >= 4.5,
        `${token} must reach 4.5:1 against code header`,
      );
    }
    assert.ok(
      contrastRatio(
        color(palette, '--md-code-copy-hover-text'),
        color(palette, '--md-code-copy-hover-bg'),
      ) >= 4.5,
      'copy hover text must reach 4.5:1 against its surface',
    );
  }
});
