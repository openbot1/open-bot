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
  'modelPicker.searchEmpty',
  'modelPicker.searchResults',
];

test('Model Picker search is accessible, searches provider metadata and model IDs, and retains grouped sections', () => {
  assert.match(source, /import \{ normalizeSearchText \} from '\.\/settings\/settingsTabs'/);
  assert.match(source, /type="search"/);
  assert.match(source, /aria-label=\{t\('modelPicker\.searchLabel'\)\}/);
  assert.match(source, /aria-live="polite"/);
  assert.match(source, /role="status" data-testid="model-picker-search-empty"/);
  assert.match(source, /entry\.models\.join\(' '\)/);
  assert.match(source, /entry\.accountLabel \?\? ''/);
  assert.match(source, /normalizeSearchText\(searchable\)\.includes\(normalizedQuery\)/);
  assert.match(source, /const entries = filteredGroups\[group\]/);
  assert.ok(styles.includes('.model-picker-search {'), 'search controls have a dedicated layout');
});

test('Model Picker search labels are translated and locale objects remain aligned', () => {
  let expected = null;
  for (const [index, locale] of locales.entries()) {
    for (const key of keys) {
      assert.equal(typeof locale[key], 'string', `locale ${index} is missing ${key}`);
      assert.ok(locale[key].trim().length > 0, `locale ${index} has empty ${key}`);
    }
    const names = Object.keys(locale);
    assert.deepEqual(names, [...names].sort(), `locale ${index} keys are not alphabetically sorted`);
    if (expected) assert.deepEqual(names, expected, `locale ${index} key set differs`);
    expected = names;
  }
});
