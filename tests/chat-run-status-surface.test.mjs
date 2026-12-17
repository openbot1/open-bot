import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/styles.css', import.meta.url),
  'utf8',
);
const chat = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ChatView.tsx', import.meta.url),
  'utf8',
);

test('only semantic live status regions receive the Chat activity surface', () => {
  assert.match(styles, /\.status\[role="status"\]\s*\{/);
  assert.match(styles, /\.status\[role="status"\]\s*\{[^}]*display:\s*inline-flex/s);
  assert.match(styles, /\.status\s*\{[^}]*color:\s*var\(--text-dim\)/s);
});

test('thinking and tool activity retain polite atomic live-region semantics', () => {
  for (const id of ['chat-thinking-status', 'chat-tool-status']) {
    const region = chat.match(
      new RegExp('<div(?=[^>]*data-testid="' + id + '")[^>]*>[\\s\\S]*?<\\/div>'),
    )?.[0] ?? '';
    assert.ok(region, id + ' remains rendered');
    assert.match(region, /role="status"/);
    assert.match(region, /aria-live="polite"/);
    assert.match(region, /aria-atomic="true"/);
  }
});

test('the activity indicator is decorative and derives its surface from theme tokens', () => {
  assert.match(styles, /\.status\[role="status"\]::before\s*\{[^}]*content:\s*""/s);
  assert.match(styles, /\.status\[role="status"\]::before\s*\{[^}]*background:\s*var\(--accent\)/s);
  assert.match(styles, /\.status\[role="status"\]\s*\{[^}]*border: 1px solid color-mix\(in srgb, var\(--accent\) 24%, var\(--border\)\)/s);
  assert.match(styles, /\.status\[role="status"\]\s*\{[^}]*background: color-mix\(in srgb, var\(--bg-panel\) 88%, var\(--bg-chat\)\)/s);
});

test('the pulse animation is disabled when reduced motion is requested', () => {
  assert.match(styles, /@media \(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.status\[role="status"\]::before\s*\{[^}]*animation:\s*none/s);
});

test('forced-colors and narrow windows keep the status region perceivable', () => {
  assert.match(styles, /@media \(forced-colors:\s*active\)[\s\S]*?\.status\[role="status"\]\s*\{[^}]*border-color:\s*CanvasText[^}]*background:\s*Canvas[^}]*color:\s*CanvasText/s);
  assert.match(styles, /@media \(forced-colors:\s*active\)[\s\S]*?\.status\[role="status"\]::before\s*\{[^}]*background:\s*Highlight/s);
  assert.match(styles, /@media \(max-width:\s*720px\)[\s\S]*?\.status\[role="status"\]\s*\{[^}]*max-width:\s*100%/s);
});
