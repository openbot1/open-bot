import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = readFileSync(path.join(ROOT, 'apps/desktop/src/renderer/App.tsx'), 'utf8');
const PANEL = readFileSync(path.join(ROOT, 'apps/desktop/src/renderer/components/TaskPanel.tsx'), 'utf8');
const CSS = readFileSync(path.join(ROOT, 'apps/desktop/src/renderer/components/TaskPanel.css'), 'utf8');
const FIXTURE = readFileSync(path.join(ROOT, 'tests/fixtures/task-panel-loading-empty-harness.tsx'), 'utf8');
const VISUAL_SMOKE = readFileSync(path.join(ROOT, 'tests/task-panel-loading-empty-visual-smoke.test.mjs'), 'utf8');

test('task load failure is distinct from a successful empty result and scoped to the current bot/request', () => {
  assert.match(APP, /const \[tasksError, setTasksError\] = useState\(false\);/);
  const start = APP.indexOf('const loadTasks = useCallback(async (botId: string) => {');
  const end = APP.indexOf('\n  // Load the saved UI locale', start);
  assert.ok(start >= 0 && end > start, 'loadTasks callback is present');
  const handler = APP.slice(start, end);
  assert.match(handler, /setTasksError\(false\);\s*setTasksLoading\(true\);/);
  assert.match(handler, /catch \{\s*if \(isCurrent\(\)\) \{\s*setTasks\(\[\]\);\s*setTasksError\(true\);\s*\}\s*\}/);
  assert.match(handler, /finally \{\s*if \(isCurrent\(\)\) setTasksLoading\(false\);/);
  assert.match(APP, /<TaskPanel tasks=\{tasks\} loading=\{tasksLoading\} error=\{tasksError\}/);
});

test('TaskPanel announces and visibly reports load failure without presenting a false empty state', () => {
  assert.match(PANEL, /error\?: boolean;/);
  assert.match(PANEL, /error = false/);
  assert.match(PANEL, /loading \? t\('task\.loading'\) : error \? ''/);
  assert.match(PANEL, /\{!loading && error && \([\s\S]*?role="alert"[\s\S]*?t\('app\.loadBotsError'\)/);
  assert.match(PANEL, /\{!loading && !error && tasks\.length === 0 && \(/);
  assert.match(PANEL, /onClick=\{onRefresh\} disabled=\{loading\}/, 'refresh remains available after failure');
  assert.match(FIXTURE, /function failTaskPanelLoad\(\): boolean/);
  assert.match(FIXTURE, /render\(false, \[\], true\)/);
  assert.match(VISUAL_SMOKE, /__failTaskPanelLoad/);
  assert.match(VISUAL_SMOKE, /task-panel-error-desktop-1440x900\.png/);
  assert.match(VISUAL_SMOKE, /role=alert/);
  assert.match(CSS, /\.task-panel__error\s*\{[\s\S]*?border:\s*1px solid var\(--border\)[\s\S]*?color:\s*var\(--text\)/);
});

test('TaskPanel keeps backward-compatible loading and empty rendering for callers without an error prop', () => {
  assert.match(PANEL, /error = false/);
  assert.match(PANEL, /\{!loading && !error && tasks\.length === 0 && \(/);
});
