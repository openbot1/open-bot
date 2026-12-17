import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');
const chat = read('apps/desktop/src/renderer/components/ChatView.tsx');
const css = read('apps/desktop/src/renderer/styles.css');
const locales = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];

test('tool activity cards expose distinct running, completed and stopped states', () => {
  assert.ok(chat.includes('data-tool-status={toolStatus}'));
  assert.ok(chat.includes("const toolStatus = !ev.done ? 'running' : ev.stopped ? 'stopped' : 'done'"));
  assert.ok(chat.includes("'tool-card-status tool-card-status-' + toolStatus"));
  assert.ok(chat.includes('toolStatusLabel'));
  assert.ok(css.includes('.tool-card-status-running'));
  assert.ok(css.includes('.tool-card-status-done'));
  assert.ok(css.includes('.tool-card-status-stopped'));
});

test('tool arguments and results are separately labelled without bypassing redaction', () => {
  assert.ok(chat.includes("aria-label={t('chat.toolArguments')}"));
  assert.ok(chat.includes("t('chat.toolArguments')"));
  assert.ok(chat.includes("t('chat.toolResult')"));
  assert.ok(chat.includes('redactToolEventValue(ev.call.args ?? ev.call.arguments ?? ev.call)'));
  assert.ok(chat.includes('const safeResult = redactToolEventValue(ev.result)'));
});

test('tool cards keep long output bounded, keyboard-visible and responsive', () => {
  assert.ok(css.includes('.tool-card-summary:focus-visible'));
  assert.ok(css.includes('max-height: 360px'));
  assert.ok(css.includes('overflow-wrap: anywhere'));
  assert.ok(css.includes('@media (max-width: 600px)'));
  assert.ok(css.includes('@media (forced-colors: active)'));
});

test('tool section label is translated in every supported locale', () => {
  for (const locale of locales) {
    const dictionary = JSON.parse(read('apps/desktop/src/renderer/i18n/locales/' + locale + '.json'));
    assert.equal(typeof dictionary['chat.toolArguments'], 'string', locale + ' tool argument label missing');
    assert.ok(dictionary['chat.toolArguments'].trim().length > 0, locale + ' tool argument label empty');
  }
});
