/**
 * Chat workbench polish (v1.13).
 *
 * Protects the renderer-only interaction contract: assistant replies and
 * fenced code blocks expose accessible copy controls, clipboard fallback is
 * focus-tolerant, and the chat stays in a readable centered work column.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const locales = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];
const keys = [
  'chat.copyCode',
  'chat.copyFailed',
  'chat.copiedCode',
  'chat.copyMessage',
  'chat.copiedMessage',
  'chat.jumpToLatest',
];

test('chat workbench: clipboard helper falls back when async clipboard is unavailable or unfocused', () => {
  const source = read('apps/desktop/src/renderer/components/clipboard.ts');
  assert.match(source, /navigator\.clipboard\?\.writeText/);
  assert.match(source, /document\.createElement\('textarea'\)/);
  assert.match(source, /textarea\.focus\(\)/);
  assert.match(source, /textarea\.select\(\)/);
  assert.match(source, /document\.execCommand\('copy'\)/);
  assert.match(source, /textarea\?\.remove\(\)/);
  assert.match(source, /activeBeforeFallback = document\.activeElement/);
  assert.match(source, /activeBeforeFallback\?\.isConnected/);
  assert.match(source, /activeBeforeFallback\.focus\(\{ preventScroll: true \}\)/);
  assert.match(source, /return false/);
});

test('chat workbench: assistant messages expose copy and retain the existing speak action', () => {
  const source = read('apps/desktop/src/renderer/components/ChatView.tsx');
  assert.match(source, /import \{ copyTextToClipboard \} from '\.\/clipboard'/);
  assert.match(source, /data-testid=\{\x60copy-message-\$\{m\.id\}\x60\}/);
  assert.match(source, /onClick=\{\(\) => void copyMessage\(m\.id, m\.text\)\}/);
  assert.match(source, /data-testid=\{\x60speak-\$\{m\.id\}\x60\}/);
  assert.match(source, /messageCopyState\.result === 'copied' \? 'chat\.copiedMessage' : 'chat\.copyFailed'/);
});

test('chat workbench: fenced code blocks expose a localized copy control', () => {
  const source = read('apps/desktop/src/renderer/components/Markdown.tsx');
  assert.match(source, /function CodeBlock/);
  assert.match(source, /data-testid="copy-code-button"/);
  assert.match(source, /aria-live="polite"/);
  assert.match(source, /aria-atomic="true"/);
  assert.match(source, /copyTextToClipboard\(block\.text\)/);
  assert.match(source, /chat\.copiedCode/);
  assert.match(source, /chat\.copyFailed/);
});

test('chat workbench: reading column and tool activity align to a bounded width', () => {
  const css = read('apps/desktop/src/renderer/styles.css');
  assert.match(css, /\.msg\.assistant\s*\{[^}]*width:\s*min\(100%,\s*900px\)/s);
  assert.match(css, /\.tool-card\s*\{[^}]*width:\s*min\(100%,\s*900px\)/s);
  assert.match(css, /\.msg-actions/);
  assert.match(css, /\.md-code-copy:focus-visible/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test('chat workbench: copy labels exist in every supported locale', () => {
  for (const locale of locales) {
    const data = JSON.parse(read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`));
    for (const key of keys) {
      assert.equal(typeof data[key], 'string', `${locale} missing ${key}`);
      assert.ok(data[key].length > 0, `${locale} empty ${key}`);
    }
    assert.notEqual(data['chat.copyMessage'], data['chat.copyCode'], `${locale} copy labels must be distinct`);
  }
});


test('chat workbench: streaming preserves history position and exposes jump-to-latest', () => {
  const source = read('apps/desktop/src/renderer/components/ChatView.tsx');
  assert.match(source, /const shouldFollowChatRef = useRef\(true\)/);
  assert.match(source, /const distanceFromBottom = el\.scrollHeight - el\.scrollTop - el\.clientHeight/);
  assert.match(source, /const awayFromLatest = distanceFromBottom > 80/);
  assert.match(source, /onScroll=\{handleChatScroll\}/);
  assert.match(source, /el && shouldFollowChatRef\.current/);
  assert.match(source, /data-testid="chat-jump-to-latest"/);
  assert.match(source, /chat\.jumpToLatest/);
  assert.match(source, /shouldFollowChatRef\.current = true/);
});

test('chat workbench: jump-to-latest preserves keyboard focus when its button is removed', () => {
  const source = read('apps/desktop/src/renderer/components/ChatView.tsx');
  assert.ok(source.includes('const latestMessageRef = useRef<HTMLDivElement>(null)'));
  assert.ok(source.includes('ref={index === messages.length - 1 ? latestMessageRef : undefined}'));
  assert.ok(source.includes('<div className="chat-body" ref={bodyRef} tabIndex={-1} onScroll={handleChatScroll}>'));
  assert.ok(source.includes('tabIndex={-1}\n            className={`msg ${m.role}`}'));

  const start = source.indexOf('const jumpToLatest = () => {');
  const end = source.indexOf('\n  };', start);
  assert.ok(start >= 0 && end > start, 'jump handler must remain discoverable');
  const handler = source.slice(start, end);
  assert.ok(handler.includes('latestMessageRef.current'));
  assert.ok(handler.includes('latestMessage.focus({ preventScroll: true })'));
  assert.ok(handler.includes('else el?.focus({ preventScroll: true })'));
  assert.ok(
    handler.indexOf('el.scrollTop = el.scrollHeight') < handler.indexOf('latestMessage.focus'),
    'viewport must move before focus is transferred',
  );
  assert.ok(
    handler.indexOf('latestMessage.focus') < handler.indexOf('setShowJumpToLatest(false)'),
    'focus must move before the jump button unmounts',
  );
});

test('chat workbench: switching threads resets live-follow to the new conversation', () => {
  const app = read('apps/desktop/src/renderer/App.tsx');
  const source = read('apps/desktop/src/renderer/components/ChatView.tsx');
  assert.ok(app.includes('conversationKey={selectedThreadId}'));
  assert.ok(source.includes('conversationKey?: string | null;'));
  assert.ok(source.includes('}, [bot?.id, conversationKey]);'));
  const start = source.indexOf('// A different bot or thread is a new conversation context.');
  const end = source.indexOf('}, [bot?.id, conversationKey]);', start);
  assert.ok(start >= 0 && end > start, 'conversation context reset effect must be discoverable');
  const effect = source.slice(start, end);
  assert.ok(effect.includes('shouldFollowChatRef.current = true'));
  assert.ok(effect.includes('setShowJumpToLatest(false)'));
  assert.ok(effect.includes('el.scrollTop = el.scrollHeight'));
});

test('chat workbench: composer and tool controls use calm theme-aware surfaces and stable focus', () => {
  const css = read('apps/desktop/src/renderer/styles.css');
  const nl = String.fromCharCode(10);
  assert.ok(css.includes('.chat-header {' + nl + '  min-height: 64px;'));
  assert.ok(css.includes('.tool-card {' + nl + '  border-radius: 14px;'));
  assert.ok(css.includes('.tool-card summary {' + nl + '  padding: 11px 14px;'));
  assert.ok(css.includes('.composer-box {' + nl + '  padding: 8px 10px;'));
  assert.ok(css.includes('background: var(--bg-chat);'));
  assert.ok(css.includes('.composer-box:focus-within {'));
  assert.ok(css.includes('box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 12%, transparent);'));
  assert.ok(css.includes('min-height: 44px;'));
  assert.ok(css.includes('.chat-input > .btn:focus-visible {'));
  assert.ok(css.includes('outline: 2px solid var(--accent);'));
  assert.ok(css.includes('@media (max-width: 720px)'));
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(css.includes('.composer-box {' + nl + '    transition: none;'));
});
