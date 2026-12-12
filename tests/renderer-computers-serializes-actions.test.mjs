import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ComputersView.tsx', import.meta.url),
  'utf8',
);

test('Computers mutations share one synchronous in-flight guard', () => {
  assert.match(source, /const actionInFlight = useRef\(false\)/);
  assert.match(source, /const beginAction = \(action: string\): boolean => \{/);
  assert.match(source, /if \(!mountedRef\.current \|\| actionInFlight\.current\) return false;/);
  assert.match(source, /const finishAction = \(\) => \{/);
});

test('all Computers mutation handlers use begin/finish action guards', () => {
  const names = ['handlePlan','handleCreate','handleComputerAction','handleSetVmNetwork','handleSetVmImage','handleShed','handleSetPriority','handleSetAutoShed','handleCheckGuest'];
  for (const name of names) {
    const start = source.indexOf(`async function ${name}(`);
    assert.ok(start >= 0, `expected ${name}`);
    const next = source.indexOf('\n  async function ', start + 10);
    const end = next < 0 ? source.indexOf('\n\n  return (', start) : next;
    const handler = source.slice(start, end);
    assert.match(handler, /beginAction\(/);
    assert.match(handler, /finishAction\(\)/);
  }
});

test('Computers async reads and mutations avoid state updates after unmount', () => {
  assert.match(source, /if \(mountedRef\.current && data\)/);
  assert.match(source, /if \(mountedRef\.current && list\)/);
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== queueRequestGeneration\.current\) return;/);
  assert.match(source, /mountedRef\.current = false;\s*queueRequestGeneration\.current \+= 1;/);
});

test('Computers action controls all respect the shared busy slot', () => {
  assert.match(source, /disabled=\{planLoading \|\| busyAction !== null\}/);
  assert.match(source, /disabled=\{busyAction !== null\}/);
  assert.doesNotMatch(source, /disabled=\{busyAction ===/);
});

test('queue mutations invalidate polls started before their authoritative snapshots', () => {
  for (const name of ['handleSetPriority', 'handleSetAutoShed']) {
    const start = source.indexOf(`async function ${name}(`);
    assert.ok(start >= 0, `expected ${name}`);
    const next = source.indexOf('\n  async function ', start + 10);
    const end = next < 0 ? source.indexOf('\n\n  return (', start) : next;
    const handler = source.slice(start, end);
    const invalidate = handler.indexOf('queueRequestGeneration.current += 1;');
    const publish = handler.indexOf('setQueue(data);');
    assert.ok(invalidate >= 0, `${name} must invalidate older polls`);
    assert.ok(publish > invalidate, `${name} must invalidate older polls before publishing its queue`);
  }
});
