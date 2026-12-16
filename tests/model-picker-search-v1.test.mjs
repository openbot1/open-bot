import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../apps/desktop/src/renderer/', import.meta.url);
const source = readFileSync(new URL('components/ModelPicker.tsx', root), 'utf8');
const styles = readFileSync(new URL('styles.css', root), 'utf8');
const locales = ['en', 'vi', 'es', 'fr', 'ja', 'zh'].map((locale) =>
  JSON.parse(readFileSync(new URL(`i18n/locales/${locale}.json`, root), 'utf8')),
);
const keys = [
  'modelPicker.searchLabel',
  'modelPicker.searchPlaceholder',
  'modelPicker.clearSearch',
  'modelPicker.noSearchResults',
];

test('Model Picker search is accessible and filters the existing provider rail', () => {
  assert.ok(source.includes("import { normalizeSearchText } from './settings/settingsTabs'"));
  assert.ok(source.includes("const [searchQuery, setSearchQuery] = useState('')"));
  assert.ok(source.includes('normalizeSearchText(searchQuery)'));
  assert.ok(source.includes('searchTokens.every((token) => searchText.includes(token))'));
  for (const field of [
    'entry.label',
    'entry.providerId',
    'entry.accountLabel ??',
    'sourceText(entry)',
    'reasonText(entry)',
    '...entry.models',
  ]) {
    assert.ok(source.includes(field), `search index must include ${field}`);
  }
  assert.ok(source.includes('filteredGroups.map(({ group, entries })'));
  assert.ok(source.includes('type="search"'));
  assert.ok(source.includes('data-testid="model-picker-search"'));
  assert.ok(source.includes("aria-label={t('modelPicker.searchLabel')}"));
  assert.ok(source.includes('data-testid="model-picker-search-empty"'));
  assert.ok(source.includes('role="status"'));
  assert.ok(source.includes('data-testid="model-picker-search-clear"'));
  assert.ok(source.includes("onClick={() => setSearchQuery('')}"));
  assert.ok(source.includes('onSelect({ providerId: entry.providerId, model })'));
  assert.ok(styles.includes('.model-picker-search {'));
  assert.ok(styles.includes('.model-picker-search-controls {'));
});

test('Model Picker search labels exist in all six locales with matching sorted key sets', () => {
  let expected = null;
  for (const [index, locale] of locales.entries()) {
    for (const key of keys) {
      assert.equal(typeof locale[key], 'string', `locale ${index} missing ${key}`);
      assert.ok(locale[key].trim(), `locale ${index} has an empty ${key}`);
    }
    const localeKeys = Object.keys(locale);
    assert.deepEqual(localeKeys, [...localeKeys].sort(), `locale ${index} keys are not sorted`);
    if (expected) assert.deepEqual(localeKeys, expected, `locale ${index} key set differs`);
    expected = localeKeys;
  }
});
