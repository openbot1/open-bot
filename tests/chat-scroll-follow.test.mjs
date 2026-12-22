import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');
const chatView = read('apps/desktop/src/renderer/components/ChatView.tsx');
const styles = read('apps/desktop/src/renderer/styles.css');

test('Chat only follows streamed content while the reader remains near the latest message', () => {
  assert.match(chatView, /const followLatestRef = useRef\(true\);/);
  assert.match(chatView, /el\.scrollHeight - el\.scrollTop - el\.clientHeight <= 64/);
  assert.match(chatView, /onScroll=\{handleChatScroll\}/);
  assert.match(chatView, /if \(followLatestRef\.current\) \{\s*el\.scrollTop = el\.scrollHeight;/);
  assert.match(chatView, /firstMessageIdRef/);
});

test('Jump-to-latest is a labelled, keyboard-operable button anchored over the scroll region', () => {
  assert.match(chatView, /data-testid="chat-jump-to-latest"/);
  assert.match(chatView, /onClick=\{jumpToLatest\}/);
  assert.match(chatView, /t\('chat\.jumpToLatest'\)/);
  assert.match(styles, /\.chat-body-wrap \{[^}]*position: relative/s);
  assert.match(styles, /\.chat-jump-latest \{[^}]*position: absolute/s);
  assert.match(styles, /\.chat-jump-latest:focus-visible/);
});

test('Jump-to-latest copy exists in all shipped locales', () => {
  for (const locale of ['en', 'vi', 'es', 'fr', 'ja', 'zh']) {
    const dictionary = JSON.parse(read('apps/desktop/src/renderer/i18n/locales/' + locale + '.json'));
    assert.equal(typeof dictionary['chat.jumpToLatest'], 'string', locale + ' translation is present');
    assert.ok(dictionary['chat.jumpToLatest'].trim().length > 0, locale + ' translation is non-empty');
  }
});
