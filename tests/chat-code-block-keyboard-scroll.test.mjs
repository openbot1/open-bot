import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');

test('fenced code scroll regions are keyboard reachable and named for assistive technology', () => {
  const source = read('apps/desktop/src/renderer/components/Markdown.tsx');
  assert.match(source, /data-testid="code-block-scroll-region"/);
  assert.match(source, /role="region"/);
  assert.ok(source.includes("import { useT } from '../i18n/useT';"));
  assert.ok(source.includes("const codeBlockLabel = t('chat.codeBlockRegion');"));
  assert.ok(source.includes('aria-label={codeBlockLabel}'));
  assert.ok(source.includes('codeBlockLabel={codeBlockLabel}'));
  assert.match(source, /tabIndex={0}/);
  const css = read('apps/desktop/src/renderer/styles.css');
  assert.match(css, /\.md-code pre \{[^}]*overflow-x: auto/);
});

test('keyboard focus has a visible inset ring on the horizontally scrolling code surface', () => {
  const css = read('apps/desktop/src/renderer/styles.css');
  assert.match(css, /\.md-code pre:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/);
  assert.match(css, /\.md-code pre:focus-visible\s*\{[^}]*outline-offset:\s*-3px/);
});

test('scroll-region name is localized in every supported renderer locale', () => {
  for (const locale of ['en', 'vi', 'es', 'fr', 'ja', 'zh']) {
    const data = JSON.parse(read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`));
    assert.equal(typeof data['chat.codeBlockRegion'], 'string', `${locale} missing chat.codeBlockRegion`);
    assert.ok(data['chat.codeBlockRegion'].length > 0, `${locale} has empty chat.codeBlockRegion`);
    const keys = Object.keys(data);
    assert.deepEqual(keys, [...keys].sort(), `${locale} locale keys must remain sorted`);
  }
});
