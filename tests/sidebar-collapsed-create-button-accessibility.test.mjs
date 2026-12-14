import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const sidebar = readFileSync(
  path.join(here, '../apps/desktop/src/renderer/components/Sidebar.tsx'),
  'utf8',
);

test('collapsed sidebar create action has an accessible name and tooltip', () => {
  assert.match(
    sidebar,
    /<button className="btn" onClick={onCreate} aria-label={t\('sidebar\.createBot'\)} title={collapsed \? t\('sidebar\.createBot'\) : undefined}>/,
    'the icon-only create action must expose its localized accessible name and tooltip',
  );
  assert.match(
    sidebar,
    /\{collapsed \? '\+' : `\+ \$\{t\('sidebar\.createBot'\)\}`\}/,
    'the existing visual label must remain unchanged in expanded and collapsed modes',
  );
});

test('collapsed create action label exists in all supported locales', () => {
  for (const locale of ['vi', 'en', 'zh', 'ja', 'es', 'fr']) {
    const translations = JSON.parse(readFileSync(
      new URL(`../apps/desktop/src/renderer/i18n/locales/${locale}.json`, import.meta.url),
      'utf8',
    ));
    assert.equal(typeof translations['sidebar.createBot'], 'string', `${locale} create label must exist`);
    assert.ok(translations['sidebar.createBot'].trim().length > 0, `${locale} create label must not be empty`);
  }
});
