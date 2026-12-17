import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sidebar = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/Sidebar.tsx'), 'utf8');
const locales = ['vi', 'en', 'zh', 'ja', 'es', 'fr'];
const actionKeys = [
  'sidebar.editBot',
  'sidebar.cloneBot',
  'sidebar.deleteBot',
  'thread.rename',
  'thread.delete',
];

test('sidebar icon-only actions expose localized accessible names matching their tooltips', () => {
  for (const key of actionKeys) {
    const title = `title={t('${key}')}`;
    const label = `aria-label={t('${key}')}`;
    const offset = sidebar.indexOf(title);
    assert.notEqual(offset, -1, `${key} tooltip exists`);
    assert.ok(sidebar.slice(offset, offset + 180).includes(label), `${key} accessible name matches its tooltip`);
  }
});

test('sidebar icon-action labels exist in all supported locales', () => {
  for (const locale of locales) {
    const dictionary = JSON.parse(readFileSync(path.join(root, `apps/desktop/src/renderer/i18n/locales/${locale}.json`), 'utf8'));
    for (const key of actionKeys) {
      assert.equal(typeof dictionary[key], 'string', `${locale} is missing ${key}`);
      assert.ok(dictionary[key].trim().length > 0, `${locale} has an empty ${key}`);
    }
  }
});
