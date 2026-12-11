import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const focusHook = read('apps/desktop/src/renderer/components/useModalFocus.ts');
const botForm = read('apps/desktop/src/renderer/components/BotForm.tsx');
const sidebar = read('apps/desktop/src/renderer/components/Sidebar.tsx');
const team = read('apps/desktop/src/renderer/components/TeamView.tsx');

test('shared modal focus hook contains keyboard focus and restores only usable targets', () => {
  assert.match(focusHook, /window\.addEventListener\('keydown', onKeyDown, true\)/);
  assert.match(focusHook, /event\.key === 'Escape'/);
  assert.match(focusHook, /event\.key !== 'Tab'/);
  assert.match(focusHook, /event\.defaultPrevented/);
  assert.match(focusHook, /event\.shiftKey/);
  assert.match(focusHook, /element\.isConnected/);
  assert.match(focusHook, /element\.getClientRects\(\)\.length === 0/);
  assert.match(focusHook, /getComputedStyle\(element\)\.visibility !== 'visible'/);
  assert.match(focusHook, /element\.tabIndex >= 0/);
  assert.match(focusHook, /\[inert\], \[aria-hidden="true"\], \[aria-disabled="true"\]/);
  assert.match(focusHook, /focusFallbackOnClose/);
  assert.match(focusHook, /element\.dataset\.testid === fallbackTestId/);
});

test('only the topmost mounted modal handles keyboard events', () => {
  assert.match(focusHook, /const activeModalStack: HTMLElement\[\] = \[\]/);
  assert.match(focusHook, /activeModalStack\.push\(dialog\)/);
  assert.match(focusHook, /active\.closest<HTMLElement>\('\[role="dialog"\], \[role="alertdialog"\]'\)/);
  assert.match(focusHook, /return !focusedDialog \|\| focusedDialog === dialog/);
  assert.match(
    focusHook,
    /const isTopmost = \(\): boolean => \{\s*if \(activeModalStack\[activeModalStack\.length - 1\] !== dialog\) return false;[\s\S]*?return !focusedDialog \|\| focusedDialog === dialog;\s*\};/,
  );
  assert.match(focusHook, /if \(!isTopmost\(\) \|\| event\.defaultPrevented\) return/);
  assert.match(focusHook, /const wasTopmost = isTopmost\(\)/);
  assert.match(focusHook, /if \(!wasTopmost\) return/);
});

test('BotForm is a named modal and has a stable restoration target', () => {
  assert.match(botForm, /useModalFocus\(/);
  assert.match(botForm, /fallbackTestId: 'sidebar-create-bot'/);
  assert.match(botForm, /role="dialog"/);
  assert.match(botForm, /aria-modal="true"/);
  assert.match(botForm, /aria-labelledby=\{dialogTitleId\}/);
  assert.match(botForm, /data-testid="bot-form-dialog"/);
  assert.match(botForm, /data-testid="bot-form-cancel"/);
});

test('Sidebar thread deletion is a labelled alertdialog with safe post-delete focus', () => {
  assert.match(sidebar, /function ThreadDeleteDialog/);
  assert.match(sidebar, /role="alertdialog"/);
  assert.match(sidebar, /aria-modal="true"/);
  assert.match(sidebar, /aria-labelledby=\{titleId\}/);
  assert.match(sidebar, /aria-describedby=\{messageId\}/);
  assert.match(sidebar, /data-testid="thread-delete-dialog"/);
  assert.match(sidebar, /data-testid="thread-delete-confirm"/);
  assert.match(sidebar, /fallbackTestId: 'thread-new'/);
  assert.match(sidebar, /focusFallbackOnClose\(\)/);
  assert.match(sidebar, /data-testid="thread-delete"/);
});

test('Team import conflict decision is a labelled alertdialog with explicit choices', () => {
  assert.match(team, /function TeamImportConflictDialog/);
  assert.match(team, /role="alertdialog"/);
  assert.match(team, /aria-modal="true"/);
  assert.match(team, /aria-labelledby=\{titleId\}/);
  assert.match(team, /aria-describedby=\{descriptionId\}/);
  assert.match(team, /data-testid="team-import-conflict-dialog"/);
  assert.match(team, /fallbackTestId: 'team-view-back'/);
  assert.match(team, /data-testid="team-import-keep"/);
  assert.match(team, /data-testid="team-import-overwrite"/);
  assert.match(team, /focusFallbackOnClose\(\)/);
});
