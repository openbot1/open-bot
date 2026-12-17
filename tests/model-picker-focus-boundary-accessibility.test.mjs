import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const app = readFileSync(new URL('../apps/desktop/src/renderer/App.tsx', import.meta.url), 'utf8');
const chat = readFileSync(new URL('../apps/desktop/src/renderer/components/ChatView.tsx', import.meta.url), 'utf8');

test('Model Picker exposes a named modal and captures focus from both entry points', () => {
  assert.match(app, /const modelPickerDialogRef = useRef<HTMLDivElement \| null>\(null\)/);
  assert.match(app, /const modelPickerOpenerRef = useRef<HTMLElement \| null>\(null\)/);
  assert.match(app, /const modelPickerTitleId = useId\(\)/);
  assert.match(app, /useLayoutEffect\(\(\) => \{[\s\S]*?if \(!modelPickerOpen\) return undefined;[\s\S]*?const focusDialog = \(\): void => \{\s*modelPickerDialogRef\.current\?\.focus\(\);\s*\}[\s\S]*?focusDialog\(\)/);
  assert.match(app, /modelPickerOpenerRef\.current = document\.activeElement instanceof HTMLElement/);
  assert.match(app, /onSwitchModel=\{openModelPicker\}/);
  assert.match(app, /onOpenModelPicker=\{\(\) => \{\s*openModelPicker\(\)/);
  assert.match(app, /role="dialog"[\s\S]*?aria-modal="true"[\s\S]*?aria-labelledby=\{modelPickerTitleId\}/);
  assert.match(app, /data-testid="model-picker-dialog"/);
});

test('Model Picker traps Tab and restores focus only to a usable opener', () => {
  assert.match(app, /event\.key !== 'Tab' \|\| event\.defaultPrevented/);
  assert.match(app, /element\.tabIndex >= 0/);
  assert.match(app, /getComputedStyle\(element\)\.visibility === 'visible'/);
  assert.match(app, /canRestoreFocus\(opener\)/);
  assert.match(app, /document\.activeElement === opener/);
  assert.match(app, /if \(opener\?\.dataset\.testid === 'chat-change-model'\)/);
  assert.match(app, /const currentModelTrigger = document\.querySelector<HTMLElement>\('\[data-testid="chat-change-model"\]'\)/);
  assert.match(app, /canRestoreFocus\(currentModelTrigger\)/);
  assert.match(app, /document\.activeElement === currentModelTrigger/);
  assert.match(app, /command-palette-focus-fallback/);
  assert.match(app, /data-testid="model-picker-cancel"/);
  assert.match(chat, /data-testid="chat-change-model"/);
});

test('Model Picker retries initial focus after async dialog mount and tracks current refs', () => {
  assert.match(app, /const modelPickerOpenRef = useRef\(modelPickerOpen\)/);
  assert.match(app, /modelPickerOpenRef\.current = modelPickerOpen/);
  assert.match(app, /const focusDialog = \(\): void => \{\s*modelPickerDialogRef\.current\?\.focus\(\);\s*\}/);
  assert.match(app, /window\.requestAnimationFrame\(focusDialog\)/);
  assert.match(app, /window\.cancelAnimationFrame\(focusFrame\)/);
  assert.match(app, /const dialog = modelPickerDialogRef\.current;/);
  assert.match(app, /if \(modelPickerOpenRef\.current\) return/);
  assert.match(app, /queueMicrotask\(\(\) => \{/);
  assert.match(app, /\}, \[modelPickerOpen, selectedBotId, bots\]\)/);
});
