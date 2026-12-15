import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const renderer = readFileSync(
  new URL('../apps/desktop/src/renderer/App.tsx', import.meta.url),
  'utf8',
);
const localeCodes = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];

const mapStart = renderer.indexOf('const DESKTOP_VIEW_TITLE_KEYS: Record<string, string> = ');
assert.notEqual(mapStart, -1, 'the desktop view-title map must be declared');
const objectStart = renderer.indexOf('{', mapStart);
const objectEnd = renderer.indexOf('\n};', objectStart);
assert.notEqual(objectEnd, -1, 'the desktop view-title map must be closed');
const viewTitleKeys = JSON.parse(renderer.slice(objectStart, objectEnd + 2));

test('every non-chat renderer view has a translated desktop document title', () => {
  const stateStart = renderer.indexOf('const [view, setView] = useState<');
  assert.notEqual(stateStart, -1, 'the top-level view state must remain discoverable');
  const typeStart = renderer.indexOf('<', stateStart) + 1;
  const typeEnd = renderer.indexOf(">('chat');", typeStart);
  assert.notEqual(typeEnd, -1, 'the top-level view union must be discoverable');
  const views = [...renderer.slice(typeStart, typeEnd).matchAll(/'([^']+)'/g)]
    .map((match) => match[1]);

  assert.deepEqual(
    views.filter((view) => view !== 'chat' && !Object.prototype.hasOwnProperty.call(viewTitleKeys, view)),
    [],
    'every non-chat view needs one title mapping',
  );

  for (const locale of localeCodes) {
    const dictionary = JSON.parse(readFileSync(
      new URL(`../apps/desktop/src/renderer/i18n/locales/${locale}.json`, import.meta.url),
      'utf8',
    ));
    for (const [view, key] of Object.entries(viewTitleKeys)) {
      assert.equal(typeof dictionary[key], 'string', `${locale} title for ${view} must exist`);
      assert.ok(dictionary[key].trim().length > 0, `${locale} title for ${view} must not be empty`);
    }
  }
});

test('the native window title follows the active view, locale, and selected chat bot', () => {
  assert.ok(renderer.includes("const titleLabel = view === 'chat'"));
  assert.ok(renderer.includes('selectedBot?.name?.trim()'));
  assert.ok(renderer.includes("const documentTitle = titleLabel ? `${titleLabel} — Open Bot` : 'Open Bot';"));
  assert.ok(renderer.includes('document.title = documentTitle;'));
  assert.ok(renderer.includes('}, [documentTitle]);'));
});
