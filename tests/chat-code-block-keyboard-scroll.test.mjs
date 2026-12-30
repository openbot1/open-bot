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
  assert.match(source, /aria-label={t\('chat\.codeBlockRegion'\)}/);
  assert.match(source, /tabIndex={0}/);
  assert.ok(source.includes("import { useT } from '../i18n/useT';"));
  assert.ok(source.includes('const t = useT();'), 'code region label uses the active renderer locale');
  const css = read('apps/desktop/src/renderer/styles.css');
  assert.match(css, /\.md-code pre \{[^}]*overflow-x: auto/);
});

test('keyboard focus has a visible inset ring that outranks the app-wide focus rule', () => {
  const app = read('apps/desktop/src/renderer/App.tsx');
  const css = read('apps/desktop/src/renderer/styles.css');
  assert.ok(app.includes('className="app app-shell"'), 'the Chat workbench uses the app-shell focus scope');
  const selector = '.app-shell .md-code pre[tabindex]:focus-visible';
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, 'code-block focus selector is more specific than the app-wide [tabindex] rule');
  const rule = css.slice(start, css.indexOf('}', start));
  assert.match(rule, /outline:\s*2px solid var\(--accent\)/);
  assert.match(rule, /outline-offset:\s*-3px/);
  assert.ok(css.includes('.app-shell [tabindex]:focus-visible'), 'app-wide focus baseline remains intact');
});

test('code-region focus uses a system highlight color in forced-colors mode', () => {
  const css = read('apps/desktop/src/renderer/styles.css');
  const start = css.lastIndexOf('@media (forced-colors: active)');
  assert.ok(start >= 0, 'forced-colors rules are present');
  const forcedColors = css.slice(start);
  assert.match(forcedColors, /\.app-shell \.md-code pre\[tabindex\]:focus-visible\s*\{[^}]*outline-color:\s*Highlight/);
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
