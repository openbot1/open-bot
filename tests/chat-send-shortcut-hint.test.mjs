import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHAT = readFileSync(path.join(ROOT, 'apps/desktop/src/renderer/components/ChatView.tsx'), 'utf8');
const CSS = readFileSync(path.join(ROOT, 'apps/desktop/src/renderer/styles.css'), 'utf8');
const LOCALES = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];
// Use the platform's localized key names rather than assuming English labels.
const SHORTCUT_COPY = {
  en: ['Enter', 'Shift+Enter'],
  es: ['Enter', 'Mayús+Enter'],
  fr: ['Entrée', 'Maj+Entrée'],
  ja: ['Enter', 'Shift+Enter'],
  vi: ['Enter', 'Shift+Enter'],
  zh: ['Enter', 'Shift+Enter'],
};

test('composer keeps Enter and Shift+Enter guidance visible and associated with the textarea', () => {
  const input = CHAT.indexOf('data-testid="chat-composer-textarea"');
  assert.match(CHAT, /data-testid="chat-composer-textarea"[\s\S]*?aria-describedby="chat-send-shortcut-hint"/);
  const hint = CHAT.indexOf('id="chat-send-shortcut-hint"');
  assert.ok(input >= 0 && hint > input, 'the textarea references the persistent help rendered in its composer');
  assert.match(CHAT, /data-testid="chat-send-shortcut-hint"[\s\S]*?\{t\('chat\.sendShortcutHint'\)\}/);
  assert.match(CHAT, /if \(e\.key === 'Enter' && !e\.shiftKey\)\s*\{\s*e\.preventDefault\(\);\s*send\(\);/);
});

test('shortcut guidance is muted, readable and wraps without changing theme colors', () => {
  assert.match(
    CSS,
    /\.chat-composer-shortcut-hint\s*\{[^}]*color:\s*var\(--text-dim\)[\s\S]*?overflow-wrap:\s*anywhere;/,
  );
  assert.match(CSS, /\.chat-composer-shortcut-hint\s*\{[^}]*text-align:\s*right/);
  assert.match(CSS, /\.chat-composer-shortcut-hint\s*\{[^}]*font-size:\s*11px/);
});

test('send / newline guidance has a non-empty translation in every shipped locale', () => {
  for (const locale of LOCALES) {
    const dictionary = JSON.parse(
      readFileSync(path.join(ROOT, 'apps/desktop/src/renderer/i18n/locales', locale + '.json'), 'utf8'),
    );
    const value = dictionary['chat.sendShortcutHint'];
    assert.equal(typeof value, 'string', locale + ' shortcut hint is present');
    for (const keyName of SHORTCUT_COPY[locale]) {
      assert.ok(value.includes(keyName), locale + ' explains ' + keyName);
    }
  }
});
