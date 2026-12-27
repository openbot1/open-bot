import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const chat = read('apps/desktop/src/renderer/components/ChatView.tsx');
const styles = read('apps/desktop/src/renderer/styles.css');

test('user turns expose a copy action backed by the clipboard with visible failure feedback', () => {
  assert.match(chat, /m\.role === 'user' && m\.text && \(/);
  assert.ok(chat.includes('copy-user-turn-'), 'copy action has a stable per-message test id');
  assert.match(chat, /navigator\.clipboard\.writeText\(text\)/);
  assert.match(chat, /result: 'copied' \| 'error'/);
  assert.match(chat, /t\('canvas\.copyError'\)/);
  assert.match(chat, /t\('canvas\.copied'\)/);
});

test('user-turn copy control keeps full theme contrast and visible keyboard focus', () => {
  assert.match(styles, /\.msg\.user \.msg-action\s*\{[^}]*color:\s*var\(--bubble-user-text\)/s);
  assert.match(styles, /\.msg\.user \.msg-action:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--bubble-user-text\)/s);
  assert.doesNotMatch(styles, /\.msg\.user \.msg-action\s*\{[^}]*color-mix\([^}]*transparent/s);
});
