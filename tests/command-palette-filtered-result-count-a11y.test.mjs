import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/CommandPalette.tsx', import.meta.url),
  'utf8',
);
const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/styles.css', import.meta.url),
  'utf8',
);
const locales = ['en', 'vi', 'es', 'fr', 'ja', 'zh'].map((locale) => ({
  locale,
  values: JSON.parse(readFileSync(
    new URL(`../apps/desktop/src/renderer/i18n/locales/${locale}.json`, import.meta.url),
    'utf8',
  )),
}));

test('Command Palette announces the live filtered result count beside search', () => {
  assert.ok(source.includes("const resultCountLabel = query.trim() && items.length > 0"));
  assert.ok(source.includes("t('palette.resultCount', { count: items.length })"));
  assert.ok(source.includes(': \'\';'), 'empty queries and zero-result searches do not duplicate the empty-state announcement');
  const searchStart = source.indexOf('<div className="command-palette-search">');
  const countStart = source.indexOf('className="command-palette-count"', searchStart);
  const listStart = source.indexOf('<div id="command-palette-options"', searchStart);
  assert.ok(searchStart >= 0 && countStart > searchStart && countStart < listStart, 'count status lives beside the search field, outside the listbox');
  const countElement = source.slice(countStart, source.indexOf('</span>', countStart));
  assert.ok(countElement.includes('role="status"'));
  assert.ok(countElement.includes('aria-live="polite"'));
  assert.ok(countElement.includes('aria-atomic="true"'));
  assert.ok(countElement.includes('{resultCountLabel}'));
});

test('Command Palette result count remains readable and stable at narrow widths', () => {
  assert.ok(styles.includes('.command-palette-search > .command-palette-count'));
  assert.ok(styles.includes('font-variant-numeric: tabular-nums'));
  assert.ok(styles.includes('white-space: nowrap'));
});

test('Command Palette result-count copy exists in every supported locale', () => {
  assert.equal(locales.length, 6);
  for (const { locale, values } of locales) {
    const copy = values['palette.resultCount'];
    assert.ok(typeof copy === 'string' && copy.trim().length > 0, `missing/empty palette.resultCount in ${locale}.json`);
    assert.ok(copy.includes('{count}'), `palette.resultCount must interpolate count in ${locale}.json`);
  }
});
