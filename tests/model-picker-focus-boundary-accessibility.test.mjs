import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const APP = readFileSync(
  new URL('../apps/desktop/src/renderer/App.tsx', import.meta.url),
  'utf8',
);

const CHAT = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ChatView.tsx', import.meta.url),
  'utf8',
);

test('Model Picker is a named modal and receives synchronous initial focus after its conditional mount', () => {
  assert.ok(APP.includes('const modelPickerDialogRef = useRef<HTMLDivElement | null>(null)'));
  assert.ok(APP.includes('const modelPickerTitleId = useId()'));
  assert.ok(APP.includes('ref={modelPickerDialogRef}'));
  assert.ok(APP.includes('role="dialog"'));
  assert.ok(APP.includes('aria-modal="true"'));
  assert.ok(APP.includes('aria-labelledby={modelPickerTitleId}'));
  assert.ok(APP.includes('data-testid="model-picker-dialog"'));
  assert.ok(APP.includes('modelPickerDialogRef.current?.focus()'));
  assert.ok(APP.includes('focusDialog();'), 'focus is assigned synchronously after the conditional dialog commits');
  assert.ok(!APP.includes('requestAnimationFrame(focusDialog)'), 'no delayed focus retry may steal focus after a user presses Tab');
  assert.ok(!APP.includes('cancelAnimationFrame(focusFrame)'), 'there is no delayed focus callback to cancel');
  assert.ok(APP.includes('[modelPickerOpen, selectedBotId, bots]'));
});

test('Model Picker only installs its keyboard trap while a selected bot can render the dialog', () => {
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

test('Model Picker closes and releases the Tab trap if the selected bot disappears', () => {
  const selectedBot = APP.indexOf("const selectedBot = bots.find((b) => b.id === selectedBotId) ?? null;");
  const visibilityRef = APP.indexOf("modelPickerOpenRef.current = modelPickerOpen && selectedBot !== null;");
  const effectStart = APP.indexOf("if (!modelPickerOpen) return undefined;");
  const effectEnd = APP.indexOf("}, [modelPickerOpen, selectedBotId, bots]);", effectStart);
  const effect = APP.slice(effectStart, effectEnd);
  assert.ok(selectedBot >= 0 && visibilityRef > selectedBot, 'the open ref tracks whether the dialog can render');
  assert.ok(effect.includes("if (!selectedBot) {\n      setModelPickerOpen(false);\n      return undefined;"), 'a missing selected bot closes the orphaned modal');
  assert.ok(effect.includes("if (modelPickerOpenRef.current) return"), 'the prior effect restores focus when the dialog disappears');
});

test('Model Picker preserves an existing in-dialog focus target when bots change', () => {
  const start = APP.indexOf("if (!modelPickerOpen) return undefined;");
  const end = APP.indexOf("}, [modelPickerOpen, selectedBotId, bots]);", start);
  assert.ok(start >= 0 && end > start, 'the open-state focus effect exists');
  const effect = APP.slice(start, end);
  assert.match(
    effect,
    /if \(!modelPickerDialogRef\.current\?\.contains\(document\.activeElement\)\) \{\s*focusDialog\(\);\s*\}/,
    'bot-list refreshes only focus the dialog when focus is outside it',
  );
});

test('Model Picker restores to the current Chat Model Picker trigger before the stable workspace fallback', () => {
  const replacement = APP.indexOf("if (opener?.dataset.testid === 'chat-model-picker-open')");
  const currentTrigger = APP.indexOf('const currentModelTrigger = document.querySelector');
  const workspaceFallback = APP.lastIndexOf('workspace-new-agent');
  assert.ok(CHAT.includes('data-testid="chat-model-picker-open"'), 'ChatView exposes the same stable test id as the captured opener');
  assert.ok(replacement >= 0, 'a replaced Chat opener is recognized by its stable test id');
  assert.ok(APP.includes("document.querySelector<HTMLElement>('[data-testid=\"chat-model-picker-open\"]')"), 'App searches for the same actual Chat trigger id');
  assert.ok(currentTrigger > replacement, 'the replacement trigger is searched after the original opener is found unusable');
  assert.ok(workspaceFallback > currentTrigger, 'the stable workspace action remains the final fallback');
  assert.ok(APP.includes('if (currentModelTrigger && canRestoreFocus(currentModelTrigger))'));
  assert.ok(APP.includes('currentModelTrigger.focus()'));
  assert.ok(APP.includes('document.activeElement === currentModelTrigger'));
});
