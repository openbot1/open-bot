import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const APP = readFileSync(
  new URL('../apps/desktop/src/renderer/App.tsx', import.meta.url),
  'utf8',
);

test('Model Picker is a named modal and receives initial focus after its conditional mount', () => {
  assert.ok(APP.includes('const modelPickerDialogRef = useRef<HTMLDivElement | null>(null)'));
  assert.ok(APP.includes('const modelPickerTitleId = useId()'));
  assert.ok(APP.includes('ref={modelPickerDialogRef}'));
  assert.ok(APP.includes('role="dialog"'));
  assert.ok(APP.includes('aria-modal="true"'));
  assert.ok(APP.includes('aria-labelledby={modelPickerTitleId}'));
  assert.ok(APP.includes('data-testid="model-picker-dialog"'));
  assert.ok(APP.includes('modelPickerDialogRef.current?.focus()'));
  assert.ok(APP.includes('window.requestAnimationFrame(focusDialog)'));
  assert.ok(APP.includes('[modelPickerOpen, selectedBotId, bots]'));
});

test('Model Picker contains keyboard focus and respects already-handled Tab events', () => {
  const start = APP.indexOf("if (!modelPickerOpen) return undefined;");
  const end = APP.indexOf("}, [modelPickerOpen, selectedBotId, bots]);", start);
  assert.ok(start >= 0 && end > start, 'the open-state focus effect exists');
  const effect = APP.slice(start, end);
  assert.ok(effect.includes("event.key !== 'Tab' || event.defaultPrevented"));
  assert.ok(effect.includes("window.addEventListener('keydown', onKeyDown, true)"));
  assert.ok(effect.includes("window.removeEventListener('keydown', onKeyDown, true)"));
  assert.ok(effect.includes('last.focus()'));
  assert.ok(effect.includes('first.focus()'));
  assert.ok(effect.includes(`!element.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]')`));
});

test('Model Picker restores to its usable opener and has a command-palette fallback', () => {
  assert.ok(APP.includes('const modelPickerOpenerRef = useRef<HTMLElement | null>(null)'));
  assert.ok(APP.includes('modelPickerOpenerRef.current = document.activeElement instanceof HTMLElement'));
  assert.ok(APP.includes('const canRestoreFocus = (element: HTMLElement): boolean'));
  assert.ok(APP.includes('if (opener && canRestoreFocus(opener))'));
  assert.ok(APP.includes(`document.querySelector<HTMLElement>('[data-testid="workspace-new-agent"]')?.focus()`));
  assert.ok(APP.includes('if (modelPickerOpenRef.current) return'));
  assert.ok(APP.includes('queueMicrotask(() => {'));
});

test('Chat header and Command Palette share one opener-capturing Model Picker action', () => {
  assert.ok(APP.includes('onSwitchModel={openModelPicker}'));
  assert.ok(APP.includes('onOpenModelPicker={() => {\n            openModelPicker();\n            setPaletteOpen(false);'));
  assert.equal((APP.match(/const openModelPicker = \(\): void => \{/g) ?? []).length, 1);
});

test('Cancel remains an explicit Model Picker control with a stable test id', () => {
  assert.ok(APP.includes('data-testid="model-picker-cancel"'));
  assert.ok(APP.includes('onClick={() => setModelPickerOpen(false)}'));
});
