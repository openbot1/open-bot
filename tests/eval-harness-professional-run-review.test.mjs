import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENT_PATH = path.join(REPO, 'apps/desktop/src/renderer/components/EvalHarnessView.tsx');
const STYLE_PATH = path.join(REPO, 'apps/desktop/src/renderer/components/EvalHarnessView.css');
const APP_PATH = path.join(REPO, 'apps/desktop/src/renderer/App.tsx');
const LOCALES = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];
const CHECK_KIND_LABEL_KEYS = [
  'evalHarness.checkKind.toolUsed',
  'evalHarness.checkKind.toolNotUsed',
  'evalHarness.checkKind.noErrors',
  'evalHarness.checkKind.tokensUnder',
  'evalHarness.checkKind.durationUnder',
  'evalHarness.checkKind.fileChanged',
  'evalHarness.checkKind.textContains',
];
const REPORT_STATUS_LABEL_KEYS = [
  'evalHarness.reportStatus.passed',
  'evalHarness.reportStatus.failed',
  'evalHarness.reportStatus.skipped',
];

const read = (file) => fs.readFileSync(file, 'utf8');

test('Eval Harness ignores stale suite refreshes and stale run results', () => {
  const source = read(COMPONENT_PATH);
  assert.ok(source.includes('loadSequenceRef = useRef(0)'));
  assert.ok(source.includes('sequence !== loadSequenceRef.current'));
  assert.ok(source.includes('sequence === loadSequenceRef.current'));
  assert.ok(source.includes('selectedSuiteIdRef.current === targetSuiteId'));
  assert.ok(source.includes('selectedSuiteIdRef.current = nextId'));
  assert.ok(!source.includes('}, [t, selectedSuiteId])'), 'changing selected suite must not refetch both lists');
});

test('Eval Harness presents suite builder and per-check report semantics', () => {
  const source = read(COMPONENT_PATH);
  for (const fragment of [
    'aria-labelledby="eval-harness-title"',
    'aria-busy={loading || busy}',
    'role="alert"',
    'role="status"',
    'aria-live="polite"',
    'eval-harness__suite-controls',
    'eval-harness__case-grid',
    'eval-harness__builder',
    'eval-harness__report-stats',
    'role="progressbar"',
    'report.results.map',
    'result.checks.map',
    'eval-harness__check-indicator',
    "className={check.passed ? 'eval-harness__check eval-harness__check--pass' : 'eval-harness__check eval-harness__check--fail'}",
    'report.skipped.map',
  ]) {
    assert.ok(source.includes(fragment), 'missing expected UI fragment: ' + fragment);
  }
});


test('Eval Harness announces loading outside its aria-busy main region', () => {
  const source = read(COMPONENT_PATH);
  const styles = read(STYLE_PATH);
  const liveRegion = source.indexOf('className="eval-harness__live-status"');
  const busyMain = source.indexOf('<main className="eval-harness"');
  assert.ok(liveRegion >= 0 && liveRegion < busyMain, 'live region must precede the busy main');
  assert.ok(source.includes('role="status" aria-live="polite" aria-atomic="true"'));
  assert.ok(source.includes("{loading || busy ? t('marketplace.loading') : ''}"));
  assert.ok(source.includes('<p className="eval-harness__loading" aria-hidden="true">'), 'visible loading copy must not duplicate the live announcement');
  assert.ok(styles.includes('.eval-harness__live-status {'));
  assert.ok(styles.includes('clip: rect(0, 0, 0, 0);'));
});

test('Eval Harness route remains connected and reports only recorded-run results', () => {
  const source = read(COMPONENT_PATH);
  const app = read(APP_PATH);
  assert.ok(app.includes("import EvalHarnessView from './components/EvalHarnessView'"));
  assert.ok(app.includes("view === 'eval-harness'"));
  assert.ok(source.includes('deterministic and free, never a live run'));
  assert.ok(source.includes("callOpenBot<EvalSuiteReportView>('evals:run-suite'"));
});

test('Eval Harness styles support narrow windows, keyboard, reduced motion and high contrast', () => {
  const styles = read(STYLE_PATH);
  assert.match(styles, /@media \(max-width: 760px\)/);
  assert.match(styles, /@media \(max-width: 520px\)/);
  assert.match(styles, /:focus-visible/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
  assert.match(styles, /forced-colors: active/);
  assert.match(styles, /var\(--bg-panel\)/);
  assert.match(styles, /var\(--accent\)/);
});

test('Eval Harness localizes machine check kinds and report status labels', () => {
  const source = read(COMPONENT_PATH);
  assert.ok(source.includes('t(CHECK_KIND_LABEL_KEYS[kind])'));
  assert.ok(!source.includes('{kind}</option>'), 'machine check identifiers must not be displayed as labels');
  for (const status of ['PASS', 'FAIL', 'SKIP']) {
    assert.ok(!source.includes('<span>' + status + '</span>'), 'report status must use translated labels: ' + status);
  }
  for (const key of CHECK_KIND_LABEL_KEYS) {
    assert.ok(source.includes("'" + key + "'"), 'missing check-kind translation mapping: ' + key);
  }
  for (const key of REPORT_STATUS_LABEL_KEYS) {
    assert.ok(source.includes("t('" + key + "')"), 'missing report status translation: ' + key);
  }
});

test('Eval Harness translation keys exist in every shipped locale', () => {
  const source = read(COMPONENT_PATH);
  const keys = [...source.matchAll(/t\('([a-zA-Z0-9_.]+)'/g)].map((match) => match[1]);
  keys.push(...CHECK_KIND_LABEL_KEYS, ...REPORT_STATUS_LABEL_KEYS);
  for (const locale of LOCALES) {
    const dictionary = JSON.parse(read(path.join(REPO, 'apps/desktop/src/renderer/i18n/locales', locale + '.json')));
    for (const key of keys) {
      assert.equal(typeof dictionary[key], 'string', locale + ' missing ' + key);
      assert.ok(dictionary[key].trim().length > 0, locale + ' empty ' + key);
    }
  }
});
