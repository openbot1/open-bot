import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const chat = read('apps/desktop/src/renderer/components/ChatView.tsx');
const styles = read('apps/desktop/src/renderer/styles.css');

test('tool arguments and results are copied from the same redacted text shown in Chat', () => {
  assert.match(chat, /const safeArguments = JSON\.stringify\(\s*redactToolEventValue\(/s);
  assert.ok(chat.includes("copyToolOutput(ev.id, 'arguments', safeArguments)"));
  assert.ok(chat.includes('redactToolEventValue(ev.result)'));
  assert.ok(chat.includes('const safeResult = ev.result === undefined ? undefined : redactToolEventValue(ev.result)'));
  assert.ok(chat.includes("copyToolOutput(ev.id, 'result', safeResultText)"));
  assert.ok(chat.includes('copy-tool-arguments-'));
  assert.ok(chat.includes('copy-tool-result-'));
  assert.match(chat, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.ok(chat.includes('className="tool-card-live-status"'));
  assert.ok(chat.includes('const toolOutputCopySequenceRef = useRef(0)'));
});

test('stale clipboard promises cannot overwrite a newer tool-output copy result', () => {
  const start = chat.indexOf('const copyToolOutput = async');
  const end = chat.indexOf('const copyUserTurn', start);
  assert.ok(start >= 0 && end > start, 'tool-output copy handler exists');
  const handler = chat.slice(start, end);
  assert.ok(handler.includes('await navigator.clipboard.writeText(text)'));
  assert.equal(handler.split('if (requestId === toolOutputCopySequenceRef.current)').length - 1, 2);
  assert.ok(handler.includes('setToolOutputCopyStatus(null)'));
});

test('tool output copy controls remain keyboard-visible and forced-colors friendly', () => {
  assert.match(styles, /\.tool-card-output-heading-row\s*\{[^}]*display: flex/s);
  assert.match(styles, /\.tool-card-copy:focus-visible\s*\{[^}]*outline: 2px solid var\(--accent\)/s);
  const forcedColorsBlocks = styles.split('@media (forced-colors: active)').slice(1);
  assert.ok(forcedColorsBlocks.some((block) => block.includes('.tool-card-copy')));
});

test('tool output copy labels are localized in every supported desktop locale', () => {
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const messages = JSON.parse(read('apps/desktop/src/renderer/i18n/locales/' + locale + '.json'));
    assert.equal(typeof messages['chat.copyOutput'], 'string', locale + ' copy label');
    assert.equal(typeof messages['chat.copiedOutput'], 'string', locale + ' success label');
    assert.equal(typeof messages['chat.copyFailed'], 'string', locale + ' failure label');
    assert.ok(messages['chat.copyOutput'].length > 0);
    assert.ok(messages['chat.copiedOutput'].length > 0);
    assert.ok(messages['chat.copyFailed'].length > 0);
    assert.deepEqual(Object.keys(messages), [...Object.keys(messages)].sort(), locale + ' locale keys must remain sorted');
  }
});
