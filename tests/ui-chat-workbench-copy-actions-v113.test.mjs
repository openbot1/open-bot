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
  const historyRegion = source.match(/<div className="chat-body"[^>]*>/)?.[0] ?? '';
  assert.match(historyRegion, /ref={bodyRef}/);
  assert.match(historyRegion, /tabIndex={-1}/);
  assert.match(historyRegion, /onScroll={handleChatScroll}/);
  assert.match(historyRegion, /role="region"/);
  assert.match(historyRegion, /data-testid="chat-history-region"/);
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


const css = read('apps/desktop/src/renderer/styles.css');
const sidebar = read('apps/desktop/src/renderer/components/Sidebar.tsx');

test('Sidebar selected bot and thread rows use existing active state with clear visual hierarchy', () => {
  assert.match(sidebar, /className=\{\x60bot-item \$\{bot\.id === selectedBotId \? 'active' : ''\}\x60\}/);
  assert.match(sidebar, /className=\{\x60bot-item \$\{thread\.id === selectedThreadId \? 'active' : ''\}\x60\}/);
  assert.match(css, /\.sidebar \.bot-item\.active\s*\{[^}]*border-color:\s*var\(--accent\);[\s\S]*?box-shadow:\s*inset 3px 0 0 var\(--accent\);/);
});

test('Sidebar search and navigation menu have visible focus and consistent controls', () => {
  assert.match(css, /\.sidebar input\[type="search"\]\s*\{[^}]*border-radius:\s*10px/);
  assert.match(css, /\.sidebar input\[type="search"\]:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/);
  assert.match(css, /\.sidebar-nav-dropdown \.btn:hover\s*\{[^}]*background:\s*var\(--bg-chat\)/);
  assert.match(css, /\.sidebar-nav-dropdown \.btn:focus-visible,[\s\S]*?outline:\s*2px solid var\(--accent\)/);
});

test('Sidebar polish respects the existing collapsed rail and reduced-motion preference', () => {
  assert.match(css, /\.sidebar\.collapsed\s*\{[^}]*padding:\s*12px 8px/);
  assert.match(css, /\.sidebar\.collapsed \.bot-avatar\s*\{[^}]*width:\s*34px;[\s\S]*?height:\s*34px/);
  assert.match(css, /@media \(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.sidebar \.bot-item\s*\{[^}]*transition:\s*none/);
});

test('Selected bot and thread controls expose current selection to assistive technology', () => {
  const selectedBotState = "aria-current={bot.id === selectedBotId ? 'true' : undefined}";
  assert.equal(sidebar.split(selectedBotState).length - 1, 2);
  assert.ok(sidebar.includes("aria-current={hit.thread.id === selectedThreadId ? 'true' : undefined}"));
  assert.ok(sidebar.includes("aria-current={thread.id === selectedThreadId ? 'true' : undefined}"));
});


test('Sidebar navigation uses a labeled landmark and exposes the native disclosure state', () => {
  assert.ok(sidebar.includes("<nav className=\"sidebar-nav\" aria-label={t('sidebar.navigation')}>"));
  assert.ok(sidebar.includes('aria-expanded={navOpen}'));
  assert.ok(sidebar.includes('aria-controls="sidebar-nav-dropdown"'));
  assert.ok(sidebar.includes('id="sidebar-nav-dropdown"'));
  assert.ok(!sidebar.includes('aria-haspopup="menu"'));
  assert.ok(!sidebar.includes('role="menu"'));
});

test('Sidebar preserves selected and focused navigation in Windows forced-colors mode', () => {
  const start = css.indexOf('@media (forced-colors: active)');
  assert.ok(start >= 0, 'forced-colors rules must be present');
  const forced = css.slice(start);

  assert.match(forced, /\.sidebar \.bot-item\.active\s*\{[^}]*border-color:\s*Highlight/);
  assert.match(forced, /\.sidebar \.bot-item\.active\s*\{[^}]*outline:\s*1px solid Highlight/);
  assert.match(forced, /\.sidebar\.collapsed \.bot-item\.active\s*\{[^}]*outline:\s*2px solid Highlight/);
  assert.match(forced, /\.sidebar \.bot-item:focus-visible[\s\S]*?outline:\s*2px solid Highlight/);
  assert.match(forced, /\.sidebar input\[type="search"\][\s\S]*?border:\s*1px solid CanvasText/);
  assert.match(forced, /\.sidebar-nav-dropdown \.btn:hover\s*\{[^}]*border-color:\s*CanvasText/);
});

test('chat workbench: stale clipboard completions cannot overwrite newer feedback or changed content', () => {
  const chat = read('apps/desktop/src/renderer/components/ChatView.tsx');
  assert.match(chat, /messageCopyRequestRef/);
  assert.match(chat, /requestId !== messageCopyRequestRef\.current/);
  assert.match(chat, /messageCopyState !== null && messageCopyState\.id === m\.id && messageCopyState\.text === m\.text/);

  const markdown = read('apps/desktop/src/renderer/components/Markdown.tsx');
  assert.match(markdown, /copyRequestRef/);
  assert.match(markdown, /requestId !== copyRequestRef\.current/);
  assert.match(markdown, /copyState\?\.text === block\.text/);
});

test('chat workbench: message and code copy feedback is announced through persistent polite status regions', () => {
  const chat = read('apps/desktop/src/renderer/components/ChatView.tsx');
  assert.match(chat, /className="chat-sr-only" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(chat, /messageCopyState === null[\s\S]*?chat\.copiedMessage[\s\S]*?chat\.copyFailed/);

  const markdown = read('apps/desktop/src/renderer/components/Markdown.tsx');
  assert.match(markdown, /className="chat-sr-only" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(markdown, /currentCopyState === 'idle'[\s\S]*?chat\.copiedCode[\s\S]*?chat\.copyFailed/);

  const css = read('apps/desktop/src/renderer/styles.css');
  assert.match(css, /\.chat-sr-only\s*\{[\s\S]*?clip-path:\s*inset\(50%\)/);
});


test('copy controls use one persistent live region and do not duplicate button-level announcements', () => {
  const chat = read('apps/desktop/src/renderer/components/ChatView.tsx');
  const messageMarker = 'data-testid={`copy-message-${m.id}`}';
  const messageMarkerAt = chat.indexOf(messageMarker);
  const messageStart = chat.lastIndexOf('<button', messageMarkerAt);
  const messageEndAt = chat.indexOf('</button>', messageMarkerAt);
  const messageButton = messageStart >= 0 && messageEndAt >= messageMarkerAt
    ? chat.slice(messageStart, messageEndAt + '</button>'.length)
    : '';
  assert.ok(messageButton.length > 0, 'assistant copy button must be present');
  assert.doesNotMatch(messageButton, /aria-live|aria-atomic/);
  assert.match(chat, /className="chat-sr-only" role="status" aria-live="polite" aria-atomic="true"/);

  const markdown = read('apps/desktop/src/renderer/components/Markdown.tsx');
  const codeMarker = 'data-testid="copy-code-button"';
  const codeMarkerAt = markdown.indexOf(codeMarker);
  const codeStart = markdown.lastIndexOf('<button', codeMarkerAt);
  const codeEndAt = markdown.indexOf('</button>', codeMarkerAt);
  const codeButton = codeStart >= 0 && codeEndAt >= codeMarkerAt
    ? markdown.slice(codeStart, codeEndAt + '</button>'.length)
    : '';
  assert.ok(codeButton.length > 0, 'code copy button must be present');
  assert.doesNotMatch(codeButton, /aria-live|aria-atomic/);
  assert.match(markdown, /className="chat-sr-only" role="status" aria-live="polite" aria-atomic="true"/);
});
