/**
 * Chat transcript landmark accessibility contract.
 *
 * The message history must be reachable as a named region without making
 * streamed message content a live region (which would announce every token).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..');
const read = (file) => fs.readFileSync(path.join(repo, file), 'utf8');
const chatView = read('apps/desktop/src/renderer/components/ChatView.tsx');

test('Chat history is a named landmark for the active bot', () => {
  const opening = chatView.match(/<div className="chat-body"[^>]*>/)?.[0];
  assert.ok(opening, 'Chat history container must remain present');
  assert.match(opening, /ref={bodyRef}/, 'preserve the scroll container ref');
  assert.match(opening, /role="region"/, 'expose a navigable landmark');
  assert.match(
    opening,
    /aria-label=\{bot \? t\('chat\.historyRegionLabel', \{ name: bot\.name \}\) : t\('chat\.noBotSelected'\)\}/,
    'name the region with the current bot and provide a no-selection fallback',
  );
  assert.match(opening, /data-testid="chat-history-region"/);
  assert.ok(chatView.indexOf('{messages.map((m, index)') > chatView.indexOf(opening));
  assert.ok(chatView.indexOf('{toolEvents.map((ev)') > chatView.indexOf(opening));
  assert.doesNotMatch(opening, /aria-live/, 'do not announce streaming transcript updates');
});

test('Chat history landmark label is localized in every supported renderer locale', () => {
  for (const locale of ['en', 'vi', 'es', 'fr', 'ja', 'zh']) {
    const messages = JSON.parse(read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`));
    assert.equal(typeof messages['chat.historyRegionLabel'], 'string', `${locale} label exists`);
    assert.ok(messages['chat.historyRegionLabel'].includes('{name}'), `${locale} label includes the active bot name`);
    assert.ok(messages['chat.historyRegionLabel'].trim().length > 0, `${locale} label is not blank`);
  }
});
