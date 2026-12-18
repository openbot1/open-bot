import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  redactToolEventValue,
  REDACTED_TOOL_EVENT_VALUE,
} from '../apps/desktop/src/renderer/components/toolEventRedaction.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');
const locales = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];

test('tool activity cards show distinct running, completed and stopped states', () => {
  const chat = read('apps/desktop/src/renderer/components/ChatView.tsx');
  const css = read('apps/desktop/src/renderer/styles.css');
  assert.ok(chat.includes('data-tool-status={toolStatus}'));
  assert.ok(chat.includes("const toolStatus = !ev.done ? 'running' : ev.stopped ? 'stopped' : 'done'"));
  assert.ok(chat.includes("'tool-card-status tool-card-status-' + toolStatus"));
  assert.ok(css.includes('.tool-card-status-running'));
  assert.ok(css.includes('.tool-card-status-done'));
  assert.ok(css.includes('.tool-card-status-stopped'));
});

test('tool arguments and results are redacted before transcript rendering', () => {
  const chat = read('apps/desktop/src/renderer/components/ChatView.tsx');
  assert.ok(chat.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(chat.includes('JSON.stringify(redactToolEventValue(ev.call.args ?? ev.call.arguments ?? ev.call), null, 2)'));
  assert.ok(chat.includes('const safeResult = redactToolEventValue(ev.result)'));
  assert.ok(chat.includes('JSON.stringify(safeResult, null, 2)'));
});

test('display redaction handles credential fields, inline secrets and nested payloads without mutation', () => {
  const original = {
    headers: { Authorization: 'Bearer INLINE_BEARER_SECRET', 'x-api-key': 'INLINE_API_KEY_SECRET' },
    body: 'normal status',
    endpoint: 'https://user:password@example.test/path',
    metadata: { inputTokens: 42, outputTokens: 9 },
    nested: { jwt: 'eyJabcdefghijk.abcdefghijk.abcdefghijk' },
  };
  const safe = redactToolEventValue(original);
  assert.deepEqual(safe, {
    headers: { Authorization: REDACTED_TOOL_EVENT_VALUE, 'x-api-key': REDACTED_TOOL_EVENT_VALUE },
    body: 'normal status',
    endpoint: REDACTED_TOOL_EVENT_VALUE,
    metadata: { inputTokens: 42, outputTokens: 9 },
    nested: { jwt: REDACTED_TOOL_EVENT_VALUE },
  });
  assert.equal(original.headers.Authorization, 'Bearer INLINE_BEARER_SECRET');
});

test('tool card output is bounded, keyboard-visible, responsive and forced-colors aware', () => {
  const css = read('apps/desktop/src/renderer/styles.css');
  assert.ok(css.includes('.tool-card-summary:focus-visible'));
  assert.ok(css.includes('max-height: 360px'));
  assert.ok(css.includes('overflow-wrap: anywhere'));
  assert.ok(css.includes('@media (max-width: 600px)'));
  assert.ok(css.includes('@media (forced-colors: active)'));
});

test('tool section labels are translated in every supported locale', () => {
  for (const locale of locales) {
    const dictionary = JSON.parse(read('apps/desktop/src/renderer/i18n/locales/' + locale + '.json'));
    assert.equal(typeof dictionary['chat.toolArguments'], 'string', locale + ' tool argument label missing');
    assert.ok(dictionary['chat.toolArguments'].trim().length > 0, locale + ' tool argument label empty');
  }
});
