import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(
  path.join(here, '../apps/desktop/src/renderer/components/HarnessV2View.tsx'),
  'utf8',
);

test('Harness v2 delete alertdialog exposes its localized question as its accessible name', () => {
  assert.ok(source.includes('role="alertdialog"'), 'delete confirmation remains an alertdialog');
  assert.ok(source.includes('aria-labelledby="harness-v2-delete-confirm-title"'));
  assert.ok(source.includes('aria-describedby="harness-v2-delete-confirm-description"'));
  assert.ok(
    source.includes(`<h2 id="harness-v2-delete-confirm-title">{t('harness2.delete')}</h2>`),
    'the visible localized delete heading supplies the accessible name',
  );
  assert.ok(
    source.includes(`<p id="harness-v2-delete-confirm-description">{t('harness2.deleteConfirm', { name: deleteTarget.name })}</p>`),
    'the localized routine-specific confirmation question supplies the description',
  );
  assert.ok(source.includes("t('harness2.delete')"), 'the destructive action remains localized');
  assert.ok(source.includes("t('harness2.cancel')"), 'the cancel action remains localized');
});
test('Harness v2 delete confirmation is a labelled modal alertdialog', () => {
  assert.match(source, /className="modal-backdrop" onClick=\{dismissDeleteConfirmation\}/, 'backdrop dismissal uses the shared confirmation cleanup');
  assert.match(source, /role="alertdialog"\s+aria-modal="true"/);
  assert.match(source, /aria-labelledby="harness-v2-delete-confirm-title"/);
  assert.match(source, /aria-describedby="harness-v2-delete-confirm-description"/);
  assert.match(source, /<h2 id="harness-v2-delete-confirm-title">\{t\('harness2\.delete'\)\}<\/h2>/);
  assert.match(source, /<p id="harness-v2-delete-confirm-description">\{t\('harness2\.deleteConfirm', \{ name: deleteTarget\.name \}\)\}<\/p>/);
  assert.match(source, /onClick=\{\(event\) => event\.stopPropagation\(\)\}/);
});

test('Harness v2 delete modal moves focus safely and contains its keyboard lifecycle', () => {
  const focusEffect = source.match(
    /useLayoutEffect\(\(\) => \{\s*if \(!deleteTarget\) return undefined;([\s\S]*?)\n  \}, \[deleteTarget\]\);/,
  );
  assert.ok(focusEffect, 'delete target owns a dedicated modal focus lifecycle');
  assert.match(focusEffect[1], /deleteCancelRef\.current\?\.focus\(\)/, 'initial focus defaults to Cancel');
  assert.match(focusEffect[1], /event\.key === 'Escape'[\s\S]*?dismissDeleteConfirmation\(\)/, 'Escape uses the shared confirmation cleanup');
  assert.match(focusEffect[1], /event\.key !== 'Tab' \|\| event\.defaultPrevented/, 'an already-handled Tab is not intercepted');
  assert.match(focusEffect[1], /event\.shiftKey[\s\S]*?last\.focus\(\)/, 'reverse Tab wraps to the final control');
  assert.match(focusEffect[1], /!event\.shiftKey[\s\S]*?first\.focus\(\)/, 'forward Tab wraps to the first control');
  assert.match(focusEffect[1], /window\.addEventListener\('keydown', onKeyDown\);/, 'keyboard containment runs in bubbling phase so nested owners can consume first');
  assert.match(focusEffect[1], /window\.removeEventListener\('keydown', onKeyDown\);/, 'the bubbling listener is removed with the modal');
  assert.doesNotMatch(focusEffect[1], /addEventListener\('keydown', onKeyDown, true\)/, 'the delete modal does not pre-empt nested keyboard owners');
  assert.match(focusEffect[1], /element\.tabIndex >= 0/, 'negative tabindex controls are excluded from Tab traversal');
  assert.match(focusEffect[1], /getComputedStyle\(element\)\.visibility === 'visible'/, 'hidden and collapsed controls are excluded');
  assert.match(focusEffect[1], /!element\.closest\('\[inert\], \[aria-hidden="true"\], \[aria-disabled="true"\]'\)/, 'aria-disabled ancestors are excluded');
  assert.match(focusEffect[1], /if \(opener && canRestoreFocus\(opener\)\)/, 'cancel restores focus only to an available invoking control');
  assert.match(focusEffect[1], /!element\.matches\(':disabled, \[hidden\], \[aria-disabled="true"\]'\)/, 'disabled and hidden openers are rejected');
  assert.match(focusEffect[1], /document\.activeElement === opener/, 'fallback runs when focus restoration does not take');
  assert.match(focusEffect[1], /routinesTabRef\.current\?\.focus\(\)/, 'a deleted or detached trigger falls back to the Routines tab');
  assert.match(source, /deleteOpenerRef\.current = event\.currentTarget/);
  const deleteRoutine = source.slice(
    source.indexOf('const deleteRoutine'),
    source.indexOf('const latestRunFor', source.indexOf('const deleteRoutine')),
  );
  assert.match(source, /const deleteTargetRef = useRef<RoutineLike \| null>\(null\)/, 'open target identity is tracked independently of an async closure');
  assert.match(source, /const dismissDeleteConfirmation = \(\): void => \{\s*deleteTargetRef\.current = null;\s*setDeleteTarget\(null\);/);
  assert.match(source, /deleteTargetRef\.current = routine;\s*setDeleteTarget\(routine\)/, 'opening a new confirmation updates identity synchronously');
  assert.match(deleteRoutine, /const target = deleteTarget;[\s\S]*?deleteHarnessRoutine\(target\.id\)/, 'delete IPC captures the selected target');
  assert.match(deleteRoutine, /const currentTarget = deleteTargetRef\.current;\s*if \(currentTarget === null \|\| currentTarget\.id === target\.id\)/, 'late completion does not close a different confirmation opened meanwhile');
  assert.match(source, /const loadAll = useCallback\(async \(showLoading = true\)/, 'background refresh can avoid the tab loading unmount');
  assert.match(source, /if \(showLoading\) setLoading\(true\)/);
  assert.match(deleteRoutine, /if \(!target \|\| deleteInFlightRef\.current\) return/, 'only one destructive IPC request can be active');
  assert.match(deleteRoutine, /deleteInFlightRef\.current = true/);
  assert.match(deleteRoutine, /finally \{\s*deleteInFlightRef\.current = false;\s*setDeleteInFlight\(false\);/, 'the delete guard is released after success or failure');
  assert.match(source, /disabled=\{deleteInFlight\} aria-busy=\{deleteInFlight\}/, 'the confirm action exposes its busy/disabled state');
  assert.match(deleteRoutine, /await loadAll\(false\)/, 'a late delete completion preserves a newer open modal');
  assert.match(deleteRoutine, /deleteOpenerRef\.current = null;\s*setDeleteTarget\(null\);\s*routinesTabRef\.current\?\.focus\(\)/, 'successful deletion restores stable focus after backdrop dismissal');
});

test('Harness v2 delete modal exposes stable Electron smoke controls', () => {
  assert.match(source, /data-testid=\{key === 'routines' \? 'harness2-routines-tab' : undefined\}/);
  assert.match(source, /data-testid="harness2-routine-delete"/);
  assert.match(source, /data-testid="harness2-delete-cancel"/);
  assert.match(source, /data-testid="harness2-delete-confirm"/);
  assert.match(source, /<button type="button" className="btn danger" data-testid="harness2-delete-confirm"/, 'destructive confirmation uses the production danger-button style');
});
