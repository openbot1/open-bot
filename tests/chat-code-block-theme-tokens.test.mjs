import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/styles.css', import.meta.url),
  'utf8',
);

test('fenced code surfaces use semantic tokens rather than fixed dark-theme colors', () => {
  assert.match(styles, /\.md-code\s*\{[^}]*border:\s*1px solid var\(--md-code-border\)[^}]*background:\s*var\(--md-code-bg\)/);
  assert.match(styles, /\.md-code-head\s*\{[^}]*color:\s*var\(--md-code-muted\)[^}]*border-bottom:\s*1px solid var\(--md-code-border\)[^}]*background:\s*var\(--md-code-head-bg\)/);
  assert.match(styles, /\.md-code pre code\s*\{[^}]*color:\s*var\(--md-code-text\)/);
});

test('Light, System Dark and explicit Dark define complete code-block palettes', () => {
  const light = styles.match(/:root\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  const systemDark = styles.match(/:root:not\(\[data-theme\]\)\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? '';
  const manualDark = styles.match(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';

  for (const palette of [light, systemDark, manualDark]) {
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
      assert.match(palette, new RegExp(token + ':\\s*#[0-9a-fA-F]{3,8}'));
    }
  }
});

test('Paper theme has a warm code palette independent of Light and Dark', () => {
  const paper = styles.match(/:root\[data-theme="paper"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(paper, /--md-code-bg:\s*#f3ead8/);
  assert.match(paper, /--md-code-head-bg:\s*#eadfc9/);
  assert.match(paper, /--md-code-text:\s*#352b1e/);
  assert.match(paper, /--md-code-border:\s*#d8c9ae/);
});

test('syntax highlighting and the code-copy control follow the active palette', () => {
  assert.match(styles, /\.tok-kw\s*\{[^}]*color:\s*var\(--md-code-keyword\)/);
  assert.match(styles, /\.tok-str\s*\{[^}]*color:\s*var\(--md-code-string\)/);
  assert.match(styles, /\.tok-com\s*\{[^}]*color:\s*var\(--md-code-comment\)/);
  assert.match(styles, /\.tok-num\s*\{[^}]*color:\s*var\(--md-code-number\)/);
  assert.match(styles, /\.md-code-copy\s*\{[^}]*color:\s*var\(--md-code-copy-text\)/);
  assert.match(styles, /\.md-code-copy:hover,[\s\S]*?background:\s*var\(--md-code-copy-hover-bg\)/);
});
