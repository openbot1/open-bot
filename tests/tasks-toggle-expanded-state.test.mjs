import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/TasksToggleButton.tsx', import.meta.url),
  'utf8',
);

test('tasks toggle exposes its controlled panel visibility to assistive technology', () => {
  assert.match(source, /data-testid="tasks-toggle"[\s\S]*aria-expanded=\{showTasks\}/);
  assert.match(source, /\{showTasks \? t\('app\.hideTasks'\) : t\('app\.showTasks'\)\}/);
  assert.match(source, /onClick=\{onToggle\}/);
});

test('running task count badge remains conditional and unchanged', () => {
  assert.match(source, /runningCount > 0/);
  assert.match(source, /data-testid="tasks-running-badge"/);
  assert.match(source, /t\('app\.runningTasks', \{ count: String\(runningCount\) \}\)/);
});
