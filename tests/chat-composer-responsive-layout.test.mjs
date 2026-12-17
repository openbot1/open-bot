import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(
  new URL('../apps/desktop/src/renderer/styles.css', import.meta.url),
  'utf8',
);
const responsiveCss = css.slice(
  css.lastIndexOf('/* v1.14 (Workbench responsive composer):'),
);

test('Chat composer can wrap action controls at intermediate window widths', () => {
  assert.match(responsiveCss, /\.chat-input\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(responsiveCss, /\.chat-input > \.btn\s*\{[^}]*flex:\s*0 0 auto;[\s\S]*?min-height:\s*44px/);
});

test('narrow Chat windows keep the composer above touch-sized actions', () => {
  const focusRuleIndex = responsiveCss.indexOf('.chat-input > .btn:focus-visible');
  const mobileStart = responsiveCss.indexOf('@media (max-width: 720px)', focusRuleIndex);
  assert.ok(mobileStart > focusRuleIndex, 'find the composer-specific mobile breakpoint');
  const mobileRules = responsiveCss.slice(mobileStart, mobileStart + 600);
  assert.match(
    mobileRules,
    /\.chat-input\s*\{[^}]*justify-content:\s*flex-end;[\s\S]*?align-items:\s*stretch;/,
  );
  assert.match(
    mobileRules,
    /\.chat-input \.composer-box\s*\{[^}]*flex:\s*1 1 100%;/,
  );
  assert.match(
    mobileRules,
    /\.chat-input > \.btn\s*\{[^}]*min-height:\s*44px;/,
  );
});

test('composer action buttons retain a visible keyboard focus indicator', () => {
  assert.match(
    responsiveCss,
    /\.chat-input > \.btn:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\);[\s\S]*?outline-offset:\s*2px;/,
  );
});

const chatView = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ChatView.tsx', import.meta.url),
  'utf8',
);

test('chat composer textarea has an explicit accessible name', () => {
  const textarea = chatView.match(/<textarea\b[\s\S]*?\/>/)?.[0];
  assert.ok(textarea, 'chat composer textarea remains present');
  assert.match(
    textarea,
    /aria-label=\{t\('chat\.composerLabel'\)\}/,
    'the composer must expose a localized accessible name independent of its placeholder',
  );
  assert.match(textarea, /placeholder=\{t\('chat\.inputPlaceholder'\)\}/);
});

test('chat composer accessible name is available in every supported locale', () => {
  for (const locale of ['en', 'vi', 'es', 'fr', 'ja', 'zh']) {
    const messages = JSON.parse(readFileSync(
      new URL('../apps/desktop/src/renderer/i18n/locales/' + locale + '.json', import.meta.url),
      'utf8',
    ));
    assert.equal(typeof messages['chat.composerLabel'], 'string', locale + ' label exists');
    assert.ok(messages['chat.composerLabel'].trim().length > 0, locale + ' label is not blank');
  }
});
