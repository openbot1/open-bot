import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const chat = read('apps/desktop/src/renderer/components/ChatView.tsx');
const styles = read('apps/desktop/src/renderer/styles.css');
const workspaceStyles = styles.slice(styles.lastIndexOf('/* Chat workspace —'));

test('ChatView keeps its conversation, tool output and composer as distinct workspace regions', () => {
  assert.ok(chat.includes('className="chat-header"'));
  assert.ok(chat.includes('className="chat-body"'));
  assert.ok(chat.includes('className="chat-input"'));
  assert.ok(chat.includes('className="tool-card"'));
  assert.ok(chat.includes('m.role'));
  assert.match(workspaceStyles, /\.chat-header\s*\{[^}]*position: sticky/s);
  assert.match(workspaceStyles, /\.chat-body\s*\{[^}]*overscroll-behavior: contain/s);
});

test('Assistant output uses a readable full-width document surface while user turns remain compact', () => {
  assert.match(workspaceStyles, /\.chat-body\s*>\s*\.msg\.assistant\s*\{[^}]*width: min\(100%, 960px\)/s);
  assert.match(workspaceStyles, /\.chat-body\s*>\s*\.msg\.assistant\s*\{[^}]*background: transparent/s);
  assert.match(workspaceStyles, /\.chat-body\s*>\s*\.msg\.user\s*\{[^}]*max-width: min\(78%, 760px\)/s);
  assert.match(workspaceStyles, /\.chat-body\s*>\s*\.tool-card\s*\{[^}]*max-width: 960px/s);
});

test('Composer has a visible focus-within state and a bounded, resizable input surface', () => {
  assert.match(workspaceStyles, /\.chat-input\s*>\s*\.composer-box\s*\{[^}]*min-width: 0/s);
  assert.match(workspaceStyles, /\.chat-input\s*>\s*\.composer-box:focus-within\s*\{[^}]*border-color: var\(--accent\)/s);
  assert.match(workspaceStyles, /\.chat-input \.composer-box textarea\s*\{[^}]*max-height: 220px/s);
  assert.match(workspaceStyles, /\.chat-input \.composer-box textarea:focus\s*\{[^}]*outline: none/s);
});

test('Chat workspace remains responsive and respects reduced-motion and forced-colors preferences', () => {
  const mobileStyles = workspaceStyles.slice(
    workspaceStyles.indexOf('@media (max-width: 720px)'),
    workspaceStyles.indexOf('@media (max-width: 420px)'),
  );
  assert.ok(mobileStyles.includes('@media (max-width: 720px)'), 'mobile breakpoint is present');
  assert.match(mobileStyles, /\.chat-input > \.composer-box\s*\{[^}]*flex-basis: 100%/s);
  assert.match(workspaceStyles, /@media \(max-width: 420px\)/);
  assert.match(workspaceStyles, /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*scroll-behavior: auto/s);
  assert.match(workspaceStyles, /@media \(forced-colors: active\)\s*\{[^}]*outline: 2px solid Highlight/s);
});

test('completed tool output stays neutral while the status chip carries success semantics', () => {
  assert.match(
    workspaceStyles,
    /\.tool-card-result pre\.result\s*\{\s*color: var\(--text\);\s*\}/s,
    'tool output uses the active theme text color instead of implying every result is successful',
  );
  assert.match(
    workspaceStyles,
    /\.tool-card-status-done\s*\{[^}]*color: var\(--ok\)/s,
    'the distinct completed status chip retains its success color',
  );
});
