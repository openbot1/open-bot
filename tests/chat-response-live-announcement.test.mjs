import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

test('ChatView announces one completed assistant response without making the streamed message tree live', () => {
  const chatView = read('apps/desktop/src/renderer/components/ChatView.tsx');

  assert.match(chatView, /responseAnnouncementPendingRef\.current = true/);
  assert.match(chatView, /responseStartMessageIdRef\.current = messages\[messages\.length - 1\]\?\.id \?\?threadId\\?: string \\| null/);
  assert.match(chatView, /if \(status !== 'idle'\) \{\s*responseRunStartedRef\.current = true;/);
  assert.match(chatView, /latestMessage\.role !== 'assistant'/);
  assert.match(chatView, /latestMessage\.text\.trim\(\)\.length === 0/);
  assert.match(chatView, /latestMessage\.id === responseStartMessageIdRef\.current/);
  assert.match(chatView, /data-testid="stop-run-button"[\s\S]*?responseAnnouncementPendingRef\.current = false[\s\S]*?onStop\(\)/);
  assert.match(chatView, /setResponseAnnouncement\(t\('chat\.responseReady'/);
  assert.match(chatView, /className="chat-sr-only"[\s\S]*?role="status"[\s\S]*?aria-live="polite"[\s\S]*?aria-atomic="true"[\s\S]*?data-testid="chat-response-announcement"/);
  assert.doesNotMatch(chatView, /className="chat-body"[^>]*(?:aria-live|role="log")/);
});

test('pending response announcements are cancelled when the bot or thread changes', () => {
  const chatView = read('apps/desktop/src/renderer/components/ChatView.tsx');
  const app = read('apps/desktop/src/renderer/App.tsx');

  assert.match(chatView, /threadId: string \| null/);
  assert.match(chatView, /responseConversationKey = JSON\.stringify\(\[bot\?\.id \?\? null, threadId\]\)/);
  assert.match(chatView, /responseConversationKeyRef\.current !== responseConversationKey/);
  assert.match(chatView, /responseAnnouncementPendingRef\.current = false/);
  assert.match(app, /<ChatView[\s\S]*?threadId=\{selectedThreadId\}/);
});

test('the announcement reuses the existing visually-hidden Chat Workbench status style', () => {
  const styles = read('apps/desktop/src/renderer/styles.css');
  assert.match(styles, /\.chat-sr-only\s*\{[^}]*position:\s*absolute;[^}]*width:\s*1px;[^}]*height:\s*1px;[^}]*overflow:\s*hidden;/s);
});

test('the completed-response announcement is localized in every desktop locale', () => {
  for (const locale of ['en', 'vi', 'es', 'fr', 'ja', 'zh']) {
    const messages = JSON.parse(read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`));
    assert.equal(typeof messages['chat.responseReady'], 'string', `${locale} is missing chat.responseReady`);
    assert.ok(messages['chat.responseReady'].includes('{name}'), `${locale} must interpolate the bot name`);
  }
});
