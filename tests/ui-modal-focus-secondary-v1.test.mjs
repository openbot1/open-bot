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
const app = read('apps/desktop/src/renderer/App.tsx');
const team = read('apps/desktop/src/renderer/components/TeamView.tsx');
const confirmModal = read('apps/desktop/src/renderer/components/ConfirmModal.tsx');
const styles = read('apps/desktop/src/renderer/styles.css');

test('shared modal focus hook contains keyboard focus and restores only usable targets', () => {
  assert.match(focusHook, /document\.addEventListener\('keydown', onKeyDown\)/);
  assert.match(focusHook, /document\.removeEventListener\('keydown', onKeyDown\)/);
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
  assert.match(focusHook, /initialFocusTestId\?: string/);
  assert.ok(focusHook.includes('opener?: HTMLElement | null'));
  assert.ok(focusHook.includes('opener ?? ('), 'explicit opener takes precedence over activeElement');
  assert.match(focusHook, /element.dataset.testid === initialFocusTestId/);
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

test('shared focus hook uses bubbling so target handlers may prevent Tab', () => {
  assert.match(focusHook, /document\.addEventListener\('keydown', onKeyDown\)/);
  assert.doesNotMatch(focusHook, /window\.addEventListener\('keydown', onKeyDown, true\)/);
});

test('ConfirmModal is a labelled alertdialog with safe Cancel initial focus', () => {
  assert.ok(confirmModal.includes('useModalFocus('));
  assert.ok(confirmModal.includes("initialFocusTestId: 'confirm-modal-cancel'"));
  assert.ok(confirmModal.includes('aria-modal="true"'));
  assert.ok(confirmModal.includes('aria-labelledby={titleId}'));
  assert.ok(confirmModal.includes('aria-describedby={messageId}'));
  assert.ok(confirmModal.includes('autoFocus data-testid="confirm-modal-cancel"'));
});

test('BotForm is a named modal and has a stable restoration target', () => {
  assert.match(botForm, /useModalFocus\(/);
  assert.match(botForm, /fallbackTestId: 'workspace-new-agent'/);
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
  assert.match(sidebar, /initialFocusTestId: 'thread-delete-cancel'/);
  assert.match(sidebar, /focusFallbackOnClose\(\)/);
  assert.match(sidebar, /data-testid="thread-delete"/);
});

test('thread-delete captures its exact opener before mounting the asynchronous focus hook', () => {
  assert.ok(sidebar.includes('const deleteThreadOpenerRef = useRef<HTMLElement | null>(null);'));
  assert.match(
    sidebar,
    /const opener = event\.currentTarget;\s*opener\.closest\('aside'\)\?\.querySelectorAll<HTMLDetailsElement>\('details\.workspace-agent-actions\[open\]'\)\s*\.forEach\(\(disclosure\) => \{ disclosure\.open = false; \}\);\s*deleteThreadOpenerRef\.current = opener;\s*setDeleteTarget\(thread\);/,
    'the exact thread-delete opener is captured, open bot-action disclosures are closed, then the same opener is retained before mounting the dialog',
  );
  assert.ok(sidebar.includes('opener={deleteThreadOpenerRef.current}'));
  assert.match(sidebar, /initialFocusTestId: 'thread-delete-cancel'/);
  assert.ok(sidebar.includes('    opener,\n    onEscape: onCancel,'));
});

test('Sidebar bot action triggers remain available for exact focus restoration', () => {
  assert.match(styles, /\.sidebar \.modal h2\s*\{\s*color:\s*var\(--text\);\s*\}/);
  assert.match(sidebar, /if \(disclosure\) disclosure\.open = false;/);
  assert.match(sidebar, /onDelete\(bot, opener\)/);
  assert.match(app, /onDelete=\{\(bot, opener\) => void deleteBot\(bot, opener\)\}/);
  assert.match(sidebar, /querySelectorAll<HTMLDetailsElement>\('details\.workspace-agent-actions\[open\]'\)/);
  assert.match(sidebar, /onEdit\(bot, opener\)/);
  assert.match(sidebar, /data-testid="workspace-new-agent"/);
  assert.match(sidebar, /data-testid="thread-new"/);
});

test('async Team import preserves its opener and focuses the safe Cancel action', () => {
  assert.ok(team.includes('const importOpenerRef = useRef<HTMLElement | null>(null);'));
  assert.ok(team.includes('importOpenerRef.current = event.currentTarget;'));
  assert.ok(team.includes('opener={importOpenerRef.current}'));
  assert.match(team, /initialFocusTestId: 'team-import-cancel'/);
  assert.ok(team.includes('    opener,\n    onEscape: onCancel,'));
});

test('Team import conflict decision is a labelled alertdialog with explicit choices', () => {
  assert.match(team, /function TeamImportConflictDialog/);
  assert.match(team, /role="alertdialog"/);
  assert.match(team, /aria-modal="true"/);
  assert.match(team, /aria-labelledby=\{titleId\}/);
  assert.match(team, /aria-describedby=\{descriptionId\}/);
  assert.match(team, /data-testid="team-import-conflict-dialog"/);
  assert.match(team, /fallbackTestId: 'team-view-back'/);
  assert.match(team, /initialFocusTestId: 'team-import-cancel'/);
  assert.match(team, /data-testid="team-import-keep"/);
  assert.match(team, /data-testid="team-import-overwrite"/);
  assert.match(team, /focusFallbackOnClose\(\)/);
});

test('nested modal focus falls back to the visible parent dialog before a global target', () => {
  assert.match(focusHook, /dialog\.parentElement\?\.closest<HTMLElement>\([\s\S]*?\[role="dialog"\], \[role="alertdialog"\]/);
  const parentFallback = focusHook.indexOf('if (canReceiveFocus(parentDialog))');
  const globalFallback = focusHook.indexOf('const fallback = Array.from(document.querySelectorAll<HTMLElement>(\'[data-testid]\'))');
  assert.ok(parentFallback >= 0 && globalFallback > parentFallback, 'the parent dialog gets first refusal');
  assert.match(focusHook, /parentDialog\.focus\(\);\s*if \(document\.activeElement === parentDialog\) return;/);
});
