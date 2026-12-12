import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const renderer = readFileSync(
  new URL('../apps/desktop/src/renderer/App.tsx', import.meta.url),
  'utf8',
);
const localeCodes = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];
const titleMapMatch = renderer.match(
  /const DESKTOP_VIEW_TITLE_KEYS: Record<string, string> = (\\{[\\s\\S]*?\\n\\});/,
);
assert.ok(titleMapMatch, 'the desktop view-title map must be declared');
const viewTitleKeys = JSON.parse(titleMapMatch[1]);

test('every non-chat renderer view has a translated desktop document title', () => {
  const viewType = renderer.match(
    /const \\[view, setView\\] = useState<([\\s\\S]*?)>\\('chat'\\);/,
  )?.[1];
  assert.ok(viewType, 'the top-level view state must remain discoverable');
  const views = [...viewType.matchAll(/'([^']+)'/g)].map((match) => match[1]);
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
  assert.match(renderer, /const titleLabel = view === 'chat'/);
  assert.match(renderer, /selectedBot\\?\\.name\\?\\.trim\\(\\)/);
  assert.match(renderer, /const documentTitle = titleLabel \\? `\\$\\{titleLabel\\} — Open Bot` : 'Open Bot';/);
  assert.match(
    renderer,
    /useEffect\\(\\(\\) => \\{\\s*if \\(typeof document !== 'undefined'\\) \\{\\s*document\\.title = documentTitle;\\s*\\}\\s*\\}, \\[documentTitle\\]\\);/,
  );
});
