import assert from 'node:assert/strict';
import test from 'node:test';
import { CHAT_WELCOME_LOCALES, getChatWelcomeCopy } from '../apps/desktop/src/renderer/components/chatWelcomeCopy.ts';

test('chat welcome copy is complete and localized in all six supported languages', () => {
  assert.deepEqual([...CHAT_WELCOME_LOCALES].sort(), ['en', 'es', 'fr', 'ja', 'vi', 'zh']);
  for (const locale of CHAT_WELCOME_LOCALES) {
    const copy = getChatWelcomeCopy(locale, 'Open Bot');
    assert.ok(copy.kicker.length > 0, locale + ' kicker');
    assert.ok(copy.title.includes('Open Bot'), locale + ' bot-name interpolation');
    assert.ok(copy.description.length > 0, locale + ' description');
    assert.ok(copy.quickStartLabel.length > 0, locale + ' aria label');
    for (const action of ['plan', 'explore', 'code']) {
      assert.ok(copy[action].title.length > 0, locale + ' ' + action + ' title');
      assert.ok(copy[action].description.length > 0, locale + ' ' + action + ' description');
      assert.ok(copy[action].prompt.length > 20, locale + ' ' + action + ' prompt');
    }
  }
});

test('unknown chat welcome locale falls back to English', () => {
  assert.deepEqual(getChatWelcomeCopy('xx', 'Agent'), getChatWelcomeCopy('en', 'Agent'));
});
