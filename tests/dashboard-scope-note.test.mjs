import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardScopeNote } from '../apps/desktop/src/renderer/components/dashboardScopeNote.ts';

const locales = ['en', 'vi', 'zh', 'ja', 'es', 'fr'];

test('dashboard scope note covers every supported locale', () => {
  for (const locale of locales) {
    const note = dashboardScopeNote(locale);
    assert.ok(note.length > 0, locale);
    assert.match(note, /100|100 条|100件/);
  }
});

test('dashboard scope note explains both bounded log sampling and explicit routing markers', () => {
  const english = dashboardScopeNote('en');
  assert.match(english, /at most 100 log entries per bot/);
  assert.match(english, /explicitly marked as routing decisions/);
});

test('dashboard scope note falls back to English for unknown locales', () => {
  assert.equal(dashboardScopeNote('unknown'), dashboardScopeNote('en'));
});
