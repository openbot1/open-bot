import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const palette = readFileSync(new URL('../apps/desktop/src/renderer/components/CommandPalette.tsx', import.meta.url), 'utf8');
const app = readFileSync(new URL('../apps/desktop/src/renderer/App.tsx', import.meta.url), 'utf8');

test('Command Palette is a modal dialog with a bounded focus surface', () => {
  assert.match(palette, /ref=\{dialogRef\}/);
  assert.match(palette, /role="dialog"/);
  assert.match(palette, /aria-modal="true"/);
  assert.match(palette, /aria-label=\{t\('palette\.title'\)\}/);
  assert.match(palette, /inputRef\.current\?\.focus\(\)/);
  assert.match(palette, /event\.key !== 'Tab' \|\| event\.defaultPrevented/);
  assert.match(palette, /event\.shiftKey && \(active === first \|\| active === dialog \|\| !dialog\.contains\(active\)\)/);
  assert.match(palette, /!event\.shiftKey && \(active === last \|\| active === dialog \|\| !dialog\.contains\(active\)\)/);
  assert.match(palette, /window\.removeEventListener\('keydown', onKey, true\)/);
  assert.match(palette, /canRestoreFocus\(previouslyFocused\)/);
  assert.match(palette, /const focusTransferRef = useRef\\(false\\)/);
  assert.match(palette, /focusTransferRef\\.current = true;\\s*onOpenModelPicker\\(\\)/);
  assert.match(palette, /if \\(focusTransferRef\\.current\\) return;/);
  assert.match(palette, /command-palette-focus-fallback/);
  assert.match(app, /className="app-body" tabIndex=\{-1\} data-testid="command-palette-focus-fallback"/);
});