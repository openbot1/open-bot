import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/CommandPalette.tsx', import.meta.url),
  'utf8',
);

test('Command Palette input exposes a combobox connected to its result listbox', () => {
  assert.match(source, /import \{[^}]*\buseId\b[^}]*\} from 'react'/);
  assert.match(source, /const listboxId = useId\(\)/);
  assert.match(source, /const activeOptionId = items\.length > 0 \? \x60\$\{listboxId\}-option-\$\{active\}\x60 : undefined/);

  const inputStart = source.indexOf('data-testid="command-palette-input"');
  assert.notEqual(inputStart, -1, 'Command Palette search input remains testable');
  const inputOpen = source.lastIndexOf('<input', inputStart);
  const inputClose = source.indexOf('/>', inputStart);
  assert.ok(inputOpen >= 0 && inputClose > inputStart, 'search input element is complete');
  const input = source.slice(inputOpen, inputClose);

  assert.match(input, /role="combobox"/);
  assert.match(input, /aria-autocomplete="list"/);
  assert.match(input, /aria-haspopup="listbox"/);
  assert.match(input, /aria-expanded="true"/);
  assert.match(input, /aria-controls=\{listboxId\}/);
  assert.match(input, /aria-activedescendant=\{activeOptionId\}/);
  assert.match(input, /aria-describedby="command-palette-hint"/);
  assert.match(source, /<p id="command-palette-hint" className="palette-empty"/);

  assert.match(source, /<div id=\{listboxId\} role="listbox" aria-label=\{t\('palette\.title'\)\}>/);
  assert.match(source, /role="group" aria-labelledby=\{\x60\$\{listboxId\}-group-\$\{group\.id\}\x60\}/);
  assert.match(source, /id=\{\x60\$\{listboxId\}-group-\$\{group\.id\}\x60\} className="palette-group"/);
});

test('Command Palette options expose the active selection and stay out of sequential Tab order', () => {
  assert.match(
    source,
    /id=\{\x60\$\{listboxId\}-option-\$\{index\}\x60\}[\s\S]*?tabIndex=\{-1\}[\s\S]*?role="option"[\s\S]*?aria-selected=\{index === active\}/,
  );
  assert.match(source, /aria-activedescendant=\{activeOptionId\}/);
  assert.match(source, /items\.length > 0 \? \x60\$\{listboxId\}-option-\$\{active\}\x60 : undefined/);
  assert.match(source, /className="palette-empty" role="status"/, 'empty results are announced outside the listbox options');
});
