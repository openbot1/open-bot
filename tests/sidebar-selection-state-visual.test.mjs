import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(path.join(root, 'apps/desktop/src/renderer/styles.css'), 'utf8');
const sidebar = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/Sidebar.tsx'), 'utf8');

test('selected bots and threads have a theme-aware visible state as well as aria-pressed', () => {
  assert.match(sidebar, /aria-pressed=\{bot\.id === selectedBotId\}/,
    'expanded and collapsed bot controls expose their selected state');
  assert.match(sidebar, /aria-pressed=\{hit\.thread\.id === selectedThreadId\}/,
    'thread search results expose their selected state');
  assert.match(sidebar, /aria-pressed=\{thread\.id === selectedThreadId\}/,
    'thread rows expose their selected state');

  assert.match(css, /\.bot-item\[aria-pressed="true"\]\s*\{[\s\S]*?background:\s*color-mix\(in srgb, var\(--accent\) 10%, var\(--bg-panel\)\);/);
  assert.match(css, /\.bot-item\[aria-pressed="true"\]\s*\{[\s\S]*?box-shadow:\s*inset 3px 0 0 var\(--accent\);/);
  assert.match(css, /\.bot-item\[aria-pressed="true"\]:hover\s*\{[\s\S]*?background:\s*color-mix\(in srgb, var\(--accent\) 15%, var\(--bg-panel\)\);/);
  assert.match(css, /\.bot-avatar\[aria-pressed="true"\]\s*\{[\s\S]*?outline:\s*2px solid var\(--accent\);[\s\S]*?outline-offset:\s*3px;/);
});
