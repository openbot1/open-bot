import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/TemplatePluginModal.tsx', import.meta.url),
  'utf8',
);

test('template list loads publish only the latest mounted response', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(source, /const loadRequestGeneration = useRef\(0\)/);
  assert.match(source, /mountedRef\.current = true;\s*void loadTemplates\(\);\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadRequestGeneration\.current \+= 1;/);
  assert.match(source, /const requestId = \+\+loadRequestGeneration\.current/);
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== loadRequestGeneration\.current\) return;\s*setTemplates\(list\)/);
  assert.match(source, /if \(mountedRef\.current && requestId === loadRequestGeneration\.current && showLoading\) \{\s*setTemplatesLoading\(false\)/);
});

test('template create, apply, export, import, and delete are single-flight and unmount-safe', () => {
  assert.match(source, /const actionInFlight = useRef\(false\)/);
  assert.match(source, /if \(!mountedRef\.current \|\| actionInFlight\.current\) return false;\s*actionInFlight\.current = true;\s*setBusy\(true\)/);
  const names = ['saveTemplate', 'applyTemplate', 'exportTemplate', 'importTemplateFile', 'doDeleteTemplate'];
  for (const name of names) {
    const start = source.indexOf(`const ${name} = async`);
    assert.ok(start >= 0, `expected ${name}`);
    const next = source.indexOf('\n  const ', start + 10);
    const end = next < 0 ? source.length : next;
    const handler = source.slice(start, end);
    assert.match(handler, /beginAction\(\)/, `${name} must use the shared single-flight guard`);
    assert.match(handler, /finishAction\(\)/, `${name} must release the action guard`);
  }
  assert.match(source, /const finishAction = \(\) => \{\s*actionInFlight\.current = false;\s*if \(mountedRef\.current\) setBusy\(false\);/);
});

test('template modal feedback is announced and template switching is locked during mutations', () => {
  assert.match(source, /className="success" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(source, /className="error" role="alert" aria-atomic="true"/);
  assert.match(source, /<p className="hint" role="status" aria-live="polite" data-testid="templates-loading">/);
  assert.match(source, /<p className="error" role="alert" aria-atomic="true" data-testid="templates-error">/);
  assert.match(source, /<select value=\{selectedId\} onChange=\{\(e\) => selectTemplate\(e\.target\.value\)\} disabled=\{busy\}/);
});

test('template mutations lock the editable draft and close/retry controls while busy', () => {
  const assertDisabledControl = (start, label) => {
    const index = source.indexOf(start);
    assert.ok(index >= 0, `expected ${label}`);
    const end = source.indexOf('/>', index);
    assert.ok(end > index, `expected closing JSX for ${label}`);
    assert.ok(source.slice(index, end).includes('disabled={busy}'), `${label} must be disabled while busy`);
  };

  assertDisabledControl('<input value={formId}', 'template id field');
  assertDisabledControl('<input value={formName}', 'template name field');
  assertDisabledControl('<input\n            value={formDescription}', 'template description field');
  assertDisabledControl('<input value={formVersion}', 'template version field');
  assertDisabledControl('<input value={formAuthor}', 'template author field');
  assertDisabledControl('<input value={formMain}', 'template main field');
  assertDisabledControl('<input value={formTools}', 'template tools field');
  assertDisabledControl('<input\n                type="checkbox"\n                checked={formPermissions.includes(opt.id)}', 'template permission toggle');
  assertDisabledControl('<textarea\n            value={formEntrySource}', 'template entry source editor');
  assert.ok(source.includes('<input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} disabled={busy} />'));
  assert.ok(source.includes('onClick={onClose} disabled={busy}'));
  assert.ok(source.includes('disabled={templatesLoading || busy}'));
});
