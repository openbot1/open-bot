import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/CommandPalette.tsx', import.meta.url),
  'utf8',
);

test('Command Palette exposes a modal dialog and a labelled combobox/listbox relationship', () => {
  assert.match(source, /role="dialog"\s+aria-modal="true"/);
  assert.match(source, /role="combobox"/);
  assert.match(source, /aria-autocomplete="list"/);
  assert.match(source, /aria-haspopup="listbox"/);
  assert.match(source, /aria-controls="command-palette-listbox"/);
  assert.match(source, /aria-activedescendant=\{items\.length > 0 \? `command-palette-option-\$\{active\}` : undefined\}/);
  assert.match(source, /role="status" aria-live="polite"/);
  assert.match(source, /id="command-palette-listbox"\s+role="listbox"/);
  assert.match(source, /hidden=\{items\.length === 0\}/);
  assert.ok(
    source.indexOf('role="status" aria-live="polite"') < source.indexOf('id="command-palette-listbox"'),
    'the no-results status is outside the listbox rather than an invalid listbox child',
  );
  assert.match(source, /role="group" aria-label=\{group\.title\}/);
  assert.match(source, /role="option"\s+tabIndex=\{-1\}\s+aria-selected=\{index === active\}/);
});

test('Command Palette keeps keyboard focus in the dialog and returns focus on dismiss', () => {
  assert.match(source, /returnFocusRef\.current = document\.activeElement instanceof HTMLElement/);
  assert.match(source, /if \(returnFocus\?\.isConnected\) returnFocus\.focus\(\)/);
  const dialogStart = source.indexOf('data-testid="command-palette"');
  const inputStart = source.indexOf('<input', dialogStart);
  const dialogHandlers = source.slice(dialogStart, inputStart);
  assert.ok(dialogHandlers.includes("if (e.key === 'Tab') {"));
  assert.ok(dialogHandlers.includes('inputRef.current?.focus();'), 'Tab returns focus to the palette input even when a result option had focus');
  assert.match(source, /aria-describedby="command-palette-hint"/);
  assert.match(source, /id="command-palette-hint"/);
  assert.match(source, /onClick=\{closePalette\}/);
});
