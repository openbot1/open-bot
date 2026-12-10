import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const chat = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ChatView.tsx', import.meta.url),
  'utf8',
);
const autocomplete = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ComposerAutocomplete.tsx', import.meta.url),
  'utf8',
);

test('chat textarea announces the list autocomplete and active option', () => {
  const start = chat.indexOf('<textarea');
  const end = chat.indexOf('/>', start);
  assert.ok(start >= 0 && end > start);
  const textarea = chat.slice(start, end);
  assert.ok(textarea.includes('id="chat-composer-input"'));
  assert.ok(textarea.includes("aria-label={t('chat.inputPlaceholder')}"));
  assert.ok(textarea.includes('aria-autocomplete="list"'));
  assert.ok(textarea.includes("aria-controls={autocomplete && autocomplete.items.length > 0 ? 'composer-autocomplete' : undefined}"));
  assert.ok(textarea.includes('aria-activedescendant={'));
  assert.ok(textarea.includes('autocomplete.items.length > 0'));
  const activeIndex = '$' + '{autocomplete.activeIndex}';
  assert.ok(textarea.includes('composer-autocomplete-option-' + activeIndex));
});

test('suggestion popup is a named listbox with non-focusable options', () => {
  assert.ok(autocomplete.includes('id="composer-autocomplete"'));
  assert.ok(autocomplete.includes('role="listbox"'));
  assert.ok(autocomplete.includes('role="status"'));
  assert.ok(autocomplete.includes('aria-live="polite"'));
  assert.ok(autocomplete.includes('aria-label={label}'));
  const tick = String.fromCharCode(96);
  const optionIndex = '$' + '{index}';
  assert.ok(autocomplete.includes('id={' + tick + 'composer-autocomplete-option-' + optionIndex + tick + '}'));
  assert.ok(autocomplete.includes('role="option"'));
  assert.ok(autocomplete.includes('aria-selected={index === activeIndex}'));
  assert.ok(autocomplete.includes('onMouseDown={(e) => {'));
  assert.ok(autocomplete.includes('e.preventDefault();'));
  assert.ok(!autocomplete.includes('<button'));
});

test('textarea retains DOM focus for keyboard navigation and pointer selection', () => {
  assert.ok(chat.includes('if (handleAutocompleteKey(e)) return;'));
  assert.ok(chat.includes("e.key === 'ArrowDown' || e.key === 'ArrowUp'"));
  assert.ok(chat.includes("e.key === 'Enter' || e.key === 'Tab'"));
  assert.ok(chat.includes("e.key === 'Escape'"));
  assert.ok(autocomplete.includes('onSelect(item);'));
});
