import assert from 'node:assert/strict';
import test from 'node:test';
import { getLocale, setLocale } from '../apps/desktop/src/renderer/i18n/index.ts';

test('setLocale synchronizes document language even when the locale is unchanged', () => {
  const previousLocale = getLocale();
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const fakeDocument = { documentElement: { lang: '' } };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: fakeDocument,
  });

  try {
    assert.equal(setLocale(previousLocale), previousLocale);
    assert.equal(fakeDocument.documentElement.lang, previousLocale);

    const nextLocale = previousLocale === 'en' ? 'vi' : 'en';
    assert.equal(setLocale(nextLocale), nextLocale);
    assert.equal(fakeDocument.documentElement.lang, nextLocale);

    assert.equal(setLocale(nextLocale), nextLocale);
    assert.equal(fakeDocument.documentElement.lang, nextLocale);
  } finally {
    setLocale(previousLocale);
    if (previousDocument) {
      Object.defineProperty(globalThis, 'document', previousDocument);
    } else {
      delete globalThis.document;
    }
  }
});
