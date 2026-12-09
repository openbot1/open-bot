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
  const dialog = source.match(
    /<div className="confirm-box" role="alertdialog" aria-labelledby="([^"]+)">([\s\S]*?)<\/div>/,
  );
  assert.ok(dialog, 'delete confirmation remains an alertdialog with a labelled-by reference');

  const titleId = dialog[1];
  const content = dialog[2];
  const expectedQuestion = `<p id="${titleId}">{t('harness2.deleteConfirm', { name: deleteTarget.name })}</p>`;
  assert.ok(
    content.includes(expectedQuestion),
    'the referenced element contains the localized confirmation question',
  );
  assert.match(content, /t\('harness2\.delete'\)/, 'the destructive action remains localized');
  assert.match(content, /t\('harness2\.cancel'\)/, 'the cancel action remains localized');
});

test('Harness v2 delete confirmation is a labelled modal alertdialog', () => {
  assert.match(source, /className="modal-backdrop" onClick=\{\(\) => setDeleteTarget\(null\)\}/);
  assert.match(source, /role="alertdialog"\s+aria-modal="true"/);
  assert.match(source, /aria-labelledby="harness-v2-delete-confirm-title"/);
  assert.match(source, /aria-describedby="harness-v2-delete-confirm-description"/);
  assert.match(source, /<h2 id="harness-v2-delete-confirm-title">\{t\('harness2\.delete'\)\}<\/h2>/);
  assert.match(source, /<p id="harness-v2-delete-confirm-description">\{t\('harness2\.deleteConfirm', \{ name: deleteTarget\.name \}\)\}<\/p>/);
  assert.match(source, /onClick=\{\(event\) => event\.stopPropagation\(\)\}/);
});

test('Harness v2 delete modal moves focus safely and contains its keyboard lifecycle', () => {
  const focusEffect = source.match(
    /useEffect\(\(\) => \{\s*if \(!deleteTarget\) return undefined;([\s\S]*?)\n  \}, \[deleteTarget\]\);/,
  );
  assert.ok(focusEffect, 'delete target owns a dedicated modal focus lifecycle');
  assert.match(focusEffect[1], /deleteCancelRef\.current\?\.focus\(\)/, 'initial focus defaults to Cancel');
  assert.match(focusEffect[1], /event\.key === 'Escape'[\s\S]*?setDeleteTarget\(null\)/, 'Escape cancels the confirmation');
  assert.match(focusEffect[1], /event\.key !== 'Tab' \|\| event\.defaultPrevented/, 'an already-handled Tab is not intercepted');
  assert.match(focusEffect[1], /event\.shiftKey[\s\S]*?last\.focus\(\)/, 'reverse Tab wraps to the final control');
  assert.match(focusEffect[1], /!event\.shiftKey[\s\S]*?first\.focus\(\)/, 'forward Tab wraps to the first control');
  assert.match(focusEffect[1], /opener\?\.isConnected[\s\S]*?opener\.focus\(\)/, 'cancel restores focus to the invoking control');
  assert.match(focusEffect[1], /routinesTabRef\.current\?\.focus\(\)/, 'a deleted or detached trigger falls back to the Routines tab');
  assert.match(source, /deleteOpenerRef\.current = event\.currentTarget/);
  assert.match(source, /deleteOpenerRef\.current = null;\s*setDeleteTarget\(null\)/, 'successful deletion uses the stable focus fallback');
});
