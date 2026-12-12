import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/HookCommandSection.tsx', import.meta.url),
  'utf8',
);

test('Hook Command test runner is globally single-flight before React rerenders', () => {
  assert.match(source, /let activeHookCommandTestToken: object \| null = null/);
  assert.match(source, /const testRunInFlight = useRef\(false\)/);
  assert.match(source, /const testRunGeneration = useRef\(0\)/);
  assert.match(source, /activeHookCommandTestToken !== null/);
  assert.match(source, /activeHookCommandTestToken = requestToken/);
  assert.match(source, /disabled=\{testingName !== null \|\| globalTestInFlight\}/);
  assert.doesNotMatch(source, /disabled=\{testingName === c\.name\}/);
  assert.match(source, /testHookCommand\(view, view\.events\[0\]\)/);
});

test('Hook Command single-flight lease survives unmount until the original IPC settles', () => {
  const start = source.indexOf('useEffect(() => {');
  const end = source.indexOf('  const doTestRun = async', start);
  const lifecycle = source.slice(start, end);
  assert.match(lifecycle, /hookCommandTestListeners\.add\(syncGlobalTestState\)/);
  assert.match(lifecycle, /hookCommandTestListeners\.delete\(syncGlobalTestState\)/);
  assert.doesNotMatch(lifecycle, /activeHookCommandTestToken\s*=\s*null/);
  const handlerStart = source.indexOf('const doTestRun = async');
  const handlerEnd = source.indexOf('\n  const startAdd', handlerStart);
  const handler = source.slice(handlerStart, handlerEnd);
  assert.match(handler, /finally \{[\s\S]*?if \(activeHookCommandTestToken === requestToken\) \{[\s\S]*?activeHookCommandTestToken = null/);
});

test('Hook Command test results ignore late IPC completions after unmount', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(source, /useEffect\(\(\) => \{\s*mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*testRunGeneration\.current \+= 1;\s*testRunInFlight\.current = false;/);
  assert.match(source, /if \(mountedRef\.current && requestId === testRunGeneration\.current && result\)\s*\{\s*setTestRun/);
  const handlerStart = source.indexOf('const doTestRun = async');
  const handlerEnd = source.indexOf('\n  const startAdd', handlerStart);
  const handler = source.slice(handlerStart, handlerEnd);
  assert.match(handler, /if \(mountedRef\.current && requestId === testRunGeneration\.current && result\)/);
  assert.match(handler, /finally \{[\s\S]*?if \(requestId === testRunGeneration\.current\) \{[\s\S]*?testRunInFlight\.current = false;/);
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

test('late Hook Command completions from a previous mount cannot publish or release a new request', () => {
  const start = source.indexOf('const doTestRun = async');
  const end = source.indexOf('\n  const startAdd', start);
  const handler = source.slice(start, end);
  assert.match(handler, /testRunGeneration\.current/);
  assert.match(handler, /if \(mountedRef\.current && requestId === testRunGeneration\.current && result\)/);
  assert.match(handler, /finally \{[\s\S]*?if \(requestId === testRunGeneration\.current\)/);
  assert.match(handler, /if \(activeHookCommandTestToken === requestToken\) \{[\s\S]*?activeHookCommandTestToken = null/);
});
