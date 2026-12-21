import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/styles.css', import.meta.url),
  'utf8',
);

test('Markdown response copy has a readable typographic measure and heading hierarchy', () => {
  assert.match(styles, /\.msg \.md\s*\{[^}]*font-size:\s*14px[^}]*line-height:\s*1\.72/s);
  assert.match(styles, /\.md-h1\s*\{[^}]*font-size:\s*18px[^}]*font-weight:\s*700/s);
  assert.match(styles, /\.md-h2\s*\{[^}]*font-size:\s*16px[^}]*font-weight:\s*680/s);
  assert.match(styles, /\.md-h3\s*\{[^}]*font-size:\s*14px[^}]*font-weight:\s*650/s);
  assert.match(styles, /\.msg \.md-p\s*\{[^}]*line-height:\s*1\.72/s);
});

test('Inline code, links and keyboard focus use the active theme palette', () => {
  const inlineCode = styles.match(/\.md-inline-code\s*\{[^}]*\}/s)?.[0] ?? '';
  assert.match(inlineCode, /color:\s*var\(--text\)/);
  assert.match(inlineCode, /background:\s*var\(--bg-chat\)/);
  assert.match(inlineCode, /border:\s*1px solid var\(--border\)/);
  assert.doesNotMatch(inlineCode, /#[0-9a-f]{3,8}|rgba?\(/i);
  assert.match(styles, /\.msg \.md a\s*\{[^}]*color:\s*var\(--accent\)[^}]*text-decoration:\s*underline/s);
  assert.match(styles, /\.msg \.md a:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/s);
});

test('Lists and tables have clear hierarchy while remaining horizontally scrollable', () => {
  assert.match(styles, /\.md-list li::marker\s*\{[^}]*color:\s*var\(--accent\)/s);
  assert.match(styles, /\.md-table-wrap\s*\{[^}]*overflow-x:\s*auto/s);
  assert.match(styles, /\.md-table th\s*\{[^}]*background:\s*var\(--bg-panel\)[^}]*color:\s*var\(--text\)/s);
  assert.match(styles, /\.md-table tbody tr:nth-child\(even\)\s*\{[^}]*color-mix\(in srgb, var\(--bg-panel\) 72%, var\(--bg-chat\)\)/s);
});

test('Quotes, dividers and inline images are visually bounded by theme surfaces', () => {
  assert.match(styles, /\.md-quote\s*\{[^}]*border-left:\s*3px solid var\(--accent\)[^}]*background:\s*var\(--bg-chat\)[^}]*color:\s*var\(--text\)/s);
  assert.match(styles, /\.md-hr\s*\{[^}]*border-top:\s*1px solid var\(--border\)/s);
  assert.match(styles, /\.md-img\s*\{[^}]*max-width:\s*100%[^}]*border:\s*1px solid var\(--border\)/s);
});

test('The Markdown polish leaves fenced-code theme tokens and reduced-motion policy intact', () => {
  assert.match(styles, /\.md-code\s*\{[^}]*background:\s*var\(--md-code-bg\)/s);
  assert.match(styles, /\.tok-kw\s*\{[^}]*color:\s*var\(--md-code-keyword\)/s);
  assert.match(styles, /@media \(prefers-reduced-motion:\s*reduce\)/);
});
