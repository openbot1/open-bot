import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');
const sidebar = read('apps/desktop/src/renderer/components/Sidebar.tsx');

test('sidebar icon-only bot and thread actions expose localized accessible names', () => {
  for (const key of [
    'sidebar.editBot',
    'sidebar.cloneBot',
    'sidebar.deleteBot',
    'thread.rename',
    'thread.delete',
  ]) {
    const escapedKey = key.replace('.', '\\.');
    const pattern = `title=\\{t\\('${escapedKey}'\\)\\}[\\s\\S]{0,100}aria-label=\\{t\\('${escapedKey}'\\)\\}`;
    assert.match(sidebar, new RegExp(pattern), key + ' must provide an aria-label matching its localized tooltip');
    assert.ok(
      new RegExp(pattern).test("title={t('" + key + "')} aria-label={t('" + key + "')}"),
      key + ' constructed matcher must accept the actual JSX attribute shape',
    );
  }
  assert.match(
    sidebar,
    /aria-label=\{navOpen \? t\('sidebar\.navMenuClose'\) : t\('sidebar\.navMenu'\)\}/,
    'collapsed navigation menu must expose its localized accessible name',
  );
});

test('sidebar icon action labels exist in every supported locale', () => {
  const keys = [
    'sidebar.editBot',
    'sidebar.cloneBot',
    'sidebar.deleteBot',
    'thread.rename',
    'thread.delete',
    'sidebar.navMenu',
    'sidebar.navMenuClose',
  ];
  for (const locale of ['vi', 'en', 'zh', 'ja', 'es', 'fr']) {
    const dictionary = JSON.parse(read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`));
    for (const key of keys) {
      assert.equal(typeof dictionary[key], 'string', `${locale} is missing ${key}`);
      assert.ok(dictionary[key].trim(), `${locale} has an empty ${key}`);
    }
  }
});
