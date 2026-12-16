import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('exporting the original run log requires an accessible, explicit warning acknowledgement', () => {
  const view = read('apps/desktop/src/renderer/components/RunReplayView.tsx');
  assert.match(view, /const \[exportWarningOpen, setExportWarningOpen\] = useState\(false\);/);
  assert.match(
    view,
    /aria-haspopup="dialog"[\s\S]*?aria-controls="runlog-export-warning"[\s\S]*?onClick=\{\(\) => setExportWarningOpen\(true\)\}/,
  );
  assert.match(view, /id="runlog-export-warning"[\s\S]*?role="alertdialog"[\s\S]*?aria-modal="true"/);
  assert.match(view, /aria-labelledby="runlog-export-warning-title"/);
  assert.match(view, /aria-describedby="runlog-export-warning-description"/);
  assert.match(
    view,
    /onClick=\{\(\) => \{\s*setExportWarningOpen\(false\);\s*void doExport\(\);\s*\}\}/,
  );
  assert.match(view, /if \(event\.key === 'Escape'\) setExportWarningOpen\(false\)/);
  assert.match(view, /autoFocus onClick=\\{\\(\\) => setExportWarningOpen\\(false\\)\\}/);
  assert.match(view, /const exportTriggerRef = useRef<HTMLButtonElement>\\(null\\);/);
  assert.match(view, /ref=\\{exportTriggerRef\\}/);
  assert.match(view, /exportTriggerRef\\.current\\?\\.focus\\(\\)/);
  assert.match(view, /if \\(event\\.key !== 'Tab'\\) return;/);
  assert.match(view, /event\\.shiftKey && activeElement === firstFocusable/);
  assert.match(view, /!event\\.shiftKey && activeElement === lastFocusable/);
  assert.equal([...view.matchAll(/doExport\(\)/g)].length, 1, 'the export action must only be called by explicit confirmation');
});

test('the raw-export disclosure is translated in every shipped desktop locale', () => {
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const messages = JSON.parse(read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`));
    const keys = Object.keys(messages);
    assert.deepEqual(keys, [...keys].sort(), `${locale} locale keys must stay sorted`);
    for (const key of [
      'runlog.exportWarningTitle',
      'runlog.exportWarningBody',
      'runlog.exportWarningCancel',
      'runlog.exportWarningConfirm',
    ]) {
      assert.equal(typeof messages[key], 'string', `${locale} is missing ${key}`);
      assert.ok(messages[key].trim().length > 0, `${locale} has an empty ${key}`);
    }
  }
});
