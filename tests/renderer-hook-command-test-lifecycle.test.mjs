import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/HookCommandSection.tsx', import.meta.url),
  'utf8',
);

test('Hook Command test runner is globally single-flight before React rerenders', () => {
  assert.match(source, /const testRunInFlight = useRef\(false\)/);
  assert.match(source, /if \(!mountedRef\.current \|\| testRunInFlight\.current\) return;\s*testRunInFlight\.current = true;\s*setTestRun\(null\);\s*setTestingName\(view\.name\)/);
  assert.match(source, /disabled=\{testingName !== null\}/);
  assert.doesNotMatch(source, /disabled=\{testingName === c\.name\}/);
  assert.match(source, /testHookCommand\(view, view\.events\[0\]\)/);
});

test('Hook Command test results ignore late IPC completions after unmount', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(source, /useEffect\(\(\) => \{\s*mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*testRunInFlight\.current = false;/);
  assert.match(source, /if \(mountedRef\.current && result\) setTestRun/);
  assert.match(source, /finally \{\s*testRunInFlight\.current = false;\s*if \(mountedRef\.current\) setTestingName\(null\);\s*\}/);
});

test('Hook Command test outcomes are announced accessibly', () => {
  assert.match(source, /<p role="status" aria-live="polite" aria-atomic="true">\s*\{t\('settings\.hooksCommandTestDecision'/);
  assert.match(source, /<p className="error" role="alert" aria-atomic="true">\s*\{testRun\.result\.error/);
});

test('Hook Command retry clears any previous result before starting a new IPC test', () => {
  const start = source.indexOf('const doTestRun = async');
  const end = source.indexOf('\n  const startAdd', start);
  const handler = source.slice(start, end);
  assert.ok(handler.indexOf('setTestRun(null);') < handler.indexOf('await testHookCommand('));
});
