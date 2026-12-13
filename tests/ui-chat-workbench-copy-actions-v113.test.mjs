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
