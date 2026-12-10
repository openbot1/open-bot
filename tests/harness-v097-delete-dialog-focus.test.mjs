import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/HarnessV2View.tsx', import.meta.url),
  'utf8',
);

test('Harness V2 routine deletion uses the shared modal focus lifecycle', () => {
  assert.match(source, /import \{ useModalFocus \} from '\.\/useModalFocus'/);
  assert.match(source, /function HarnessRoutineDeleteDialog/);
  assert.match(source, /useModalFocus<HTMLDivElement>\(\{\s*fallbackTestId: 'harness2-back'/);
  assert.match(source, /role="alertdialog"\s+aria-modal="true"\s+aria-labelledby=\{titleId\}\s+aria-describedby=\{descriptionId\}/);
  assert.match(source, /data-testid="harness2-delete-dialog"/);
  assert.match(source, /data-testid="harness2-delete-cancel"/);
  assert.match(source, /data-testid="harness2-delete-confirm"/);
  assert.match(source, /cancelButtonRef\.current\?\.focus\(\)/);
  assert.match(source, /data-testid="harness2-back"/);
  assert.match(source, /data-testid="harness2-delete-trigger"/);
  assert.doesNotMatch(source, /className="confirm-box" role="alertdialog"/);
});

test('Harness V2 delete confirmation restores the stable view action only after success', () => {
  assert.match(
    source,
    /const deleted = await onConfirm\(\);[\s\S]*?if \(!deleted\) \{[\s\S]*?return;[\s\S]*?focusFallbackOnClose\(\);[\s\S]*?onCancel\(\);[\s\S]*?onDeleted\(\);/,
  );
  assert.match(source, /const deleteRoutine = async \(routineId: string\): Promise<boolean> =>/);
  assert.match(source, /await window\.openBot\.deleteHarnessRoutine\(routineId\);\s*return true;/);
  assert.match(source, /catch \(e\) \{\s*setError\(e instanceof Error \? e\.message : t\('harness2\.loadError'\)\);\s*return false;/);
  assert.match(source, /onConfirm=\{\(\) => deleteRoutine\(deleteTarget\.id\)\}/);
  assert.match(source, /onDeleted=\{\(\) => void loadAll\(\)\}/);
  assert.match(source, /setIsDeleting\(false\);\s*cancelButtonRef\.current\?\.focus\(\);\s*return;/);
});

test('Harness V2 delete action buttons cannot submit an enclosing form', () => {
  const dialog = source.match(/function HarnessRoutineDeleteDialog[\s\S]*?\n\}\n\ninterface Props/);
  assert.ok(dialog, 'delete dialog component must remain isolated');
  assert.match(dialog[0], /<button[\s\S]*?type="button"[\s\S]*?data-testid="harness2-delete-cancel"/);
  assert.match(dialog[0], /<button[\s\S]*?type="button"[\s\S]*?data-testid="harness2-delete-confirm"/);
});
