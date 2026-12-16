import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const palette = readFileSync(new URL('../apps/desktop/src/renderer/components/CommandPalette.tsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../apps/desktop/src/renderer/styles.css', import.meta.url), 'utf8');
const locales = ['en', 'vi', 'es', 'fr', 'ja', 'zh'].map((locale) =>
  JSON.parse(readFileSync(new URL(`../apps/desktop/src/renderer/i18n/locales/${locale}.json`, import.meta.url), 'utf8')),
);
const hintKeys = [
  'palette.hintTitle',
  'palette.hintNavigate',
  'palette.hintOpen',
  'palette.hintClose',
  'palette.hintToggle',
];

test('Command Palette exposes keyboard controls as grouped, visible keycaps', () => {
  assert.ok(palette.includes(`aria-label={t('${hintKeys[0]}')}`));
  assert.ok(palette.includes('className="palette-footer"'));
  for (const key of hintKeys.slice(1)) {
    assert.ok(palette.includes(`t('${key}')`), `palette does not render ${key}`);
  }
  for (const key of ['↑', '↓', 'Enter', 'Esc', 'Ctrl', '⌘', 'K']) {
    assert.ok(palette.includes(`<kbd>${key}</kbd>`), `missing visible keycap: ${key}`);
  }
  assert.ok(styles.includes('.palette-footer {'));
  assert.ok(styles.includes('.palette-shortcut kbd {'));
  assert.ok(styles.includes('@media (max-width: 640px)'));
});

test('keyboard shortcut labels are complete and alphabetically ordered in every locale', () => {
  let expectedKeys = null;
  for (const [index, locale] of locales.entries()) {
    for (const key of hintKeys) {
      assert.equal(typeof locale[key], 'string', `locale ${index} is missing ${key}`);
      assert.ok(locale[key].trim().length > 0, `locale ${index} has empty ${key}`);
    }
    const keys = Object.keys(locale);
    assert.deepEqual(keys, [...keys].sort(), `locale ${index} keys are not sorted`);
    if (expectedKeys) assert.deepEqual(keys, expectedKeys, `locale ${index} key set differs`);
    expectedKeys = keys;
  }
});
