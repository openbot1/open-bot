/**
 * Nolane UI pass (2026-12-22) — shell + chat craft regressions.
 * Static renderer checks (no Electron): grouped/filterable nav with
 * SVG icons instead of emoji, bot actions in one menu, starter
 * prompts, stream status + offline banner, checkbox width fix,
 * semantic tokens, shortId display, i18n keys in every locale.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const R = 'apps/desktop/src/renderer';

test('sidebar nav is grouped, filterable, icon-based (no emoji labels)', () => {
  const s = read(`${R}/components/Sidebar.tsx`);
  assert.match(s, /navGroupMain/);
  assert.match(s, /sidebar-nav-filter/);
  assert.match(s, /from '.\/icons'/);
  assert.doesNotMatch(s, /label: `[^`]*\$\{t\(/);
  assert.match(s, /data-testid="bot-actions"/);
});

test('icon set is stroke/currentColor and decorative', () => {
  const s = read(`${R}/components/icons.tsx`);
  assert.match(s, /stroke="currentColor"/);
  assert.match(s, /aria-hidden="true"/);
});

test('chat empty state has starter prompts; stream + offline states exist', () => {
  const s = read(`${R}/components/ChatView.tsx`);
  assert.match(s, /data-testid="starter-prompt"/);
  assert.match(s, /data-testid="stream-status"/);
  assert.match(s, /data-testid="offline-banner"/);
  assert.match(s, /addEventListener\('offline'/);
});

test('tokens + checkbox fix + sidebar overflow guard in styles.css', () => {
  const s = read(`${R}/styles.css`);
  assert.match(s, /--surface-hover:/);
  assert.match(s, /--space-4:/);
  assert.match(s, /input\[type="checkbox"\], input\[type="radio"\] \{ width: auto/);
  assert.match(s, /\.sidebar \{[^}]*overflow-x: hidden/);
  assert.match(s, /\.bot-item \.name \{[^}]*min-width: 0/);
});

test('no undefined CSS variables remain in renderer components', () => {
  const dir = path.join(root, R, 'components');
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.tsx')) continue;
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(s, /var\(--bg-dim\)|var\(--hatch-widget/, f);
  }
});

test('shortId hides raw UUIDs in settings profile', async () => {
  const { shortId } = await import(
    path.join(root, R, 'components/shortId.ts'));
  assert.equal(shortId('91d646c5-a23c-4f44-b224-39110fdfacd1'), '91d646c5…acd1');
  assert.equal(shortId('short'), 'short');
  assert.match(read(`${R}/components/ProfileSection.tsx`), /shortId\(profile\.userId\)/);
});

test('new i18n keys exist in all six locales', () => {
  const keys = ['sidebar.navGroupMain', 'sidebar.navFilterPlaceholder',
    'sidebar.botActions', 'chat.starter1', 'chat.offline', 'chat.elapsedSeconds'];
  for (const loc of ['vi', 'en', 'zh', 'ja', 'es', 'fr']) {
    const d = JSON.parse(read(`${R}/i18n/locales/${loc}.json`));
    for (const k of keys) assert.ok(d[k], `${loc} missing ${k}`);
  }
});

test('new shell/chat copy is translated in all six shipped locales', () => {
  const locales = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];
  const keys = [
    'sidebar.navGroupMain', 'sidebar.navGroupExplore', 'sidebar.navGroupAdvanced',
    'sidebar.navFilterPlaceholder', 'sidebar.navNoResults', 'sidebar.botActions',
    'chat.starterTitle', 'chat.starter1', 'chat.starter2', 'chat.starter3', 'chat.starter4',
    'chat.offline', 'chat.elapsedSeconds',
  ];
  const dictionaries = Object.fromEntries(locales.map((locale) => {
    const dictionary = JSON.parse(read(`${R}/i18n/locales/${locale}.json`));
    const entries = Object.keys(dictionary);
    assert.deepEqual(entries, [...entries].sort(), `${locale} locale keys must remain sorted`);
    for (const key of keys) assert.equal(typeof dictionary[key], 'string', `${locale} missing ${key}`);
    assert.ok(dictionary['chat.elapsedSeconds'].includes('{seconds}'), `${locale} elapsed placeholder`);
    return [locale, dictionary];
  }));
  for (const locale of ['vi', 'es', 'fr', 'ja', 'zh']) {
    for (const key of keys) {
      assert.notEqual(dictionaries[locale][key], dictionaries.en[key], `${locale} ships English fallback for ${key}`);
    }
  }
});

test('collapsed rail hides row actions; bot menu is a real menu', () => {
  const css = read(`${R}/styles.css`);
  assert.match(css, /\.sidebar\.collapsed \.icon-btn-quiet/);
  assert.match(css, /@media \(max-width: 720px\) \{ \.chat-body > \.msg/);
  const s = read(`${R}/components/Sidebar.tsx`);
  assert.match(s, /role="menuitem"/);
  assert.match(s, /aria-label=\{t\('sidebar\.createBot'\)\}/);
});

test('collapsed rail keeps expand toggle and nav dropdown escapes rail', () => {
  const css = read(`${R}/styles.css`);
  assert.match(css, /\.sidebar\.collapsed \.sidebar-collapse-toggle \{ display: inline-flex; \}/);
  assert.match(css, /\.sidebar\.collapsed \.sidebar-nav-dropdown \{[^}]*position: fixed/);
});
