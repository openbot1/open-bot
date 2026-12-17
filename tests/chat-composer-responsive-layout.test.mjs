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
const localeCodes = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];
const localeMessages = Object.fromEntries(localeCodes.map((code) => [
  code,
  JSON.parse(readFileSync(
    new URL(\`../apps/desktop/src/renderer/i18n/locales/\${code}.json\`, import.meta.url),
    'utf8',
  )),
]));

test('composer explains the supported Enter and Shift+Enter behavior in every locale', () => {
  assert.match(
    chatView,
    /data-testid="chat-send-shortcut-hint"[\\s\\S]*?\\{t\\('chat\\.sendShortcutHint'\\)\\}/,
  );
  assert.match(
    chatView,
    /if \\(e\\.key === 'Enter' && !e\\.shiftKey\\)\\s*\\{\\s*e\\.preventDefault\\(\\);\\s*send\\(\\);/,
  );
  for (const [locale, messages] of Object.entries(localeMessages)) {
    assert.equal(typeof messages['chat.sendShortcutHint'], 'string', \`\${locale} shortcut hint is present\`);
    assert.ok(messages['chat.sendShortcutHint'].trim().length > 0, \`\${locale} shortcut hint is not empty\`);
  }
});

test('composer shortcut hint stays muted and wraps within the responsive composer', () => {
  assert.match(
    responsiveCss,
    /\\.chat-composer-shortcut-hint\\s*\\{[^}]*color:\\s*var\\(--text-dim\\)[\\s\\S]*?overflow-wrap:\\s*anywhere;/,
  );
});
