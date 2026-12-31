import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpTasksView.tsx', import.meta.url),
  'utf8',
);

test('MCP Tasks loading and empty states are announced as polite atomic status updates', () => {
  assert.match(source, /role="status" aria-live="polite" aria-atomic="true" data-testid="mcp-tasks-loading"/);
  assert.match(source, /role="status" aria-live="polite" aria-atomic="true" data-testid="mcp-tasks-empty"/);
  assert.ok(source.includes("{t('mcpTasks.loading')}"));
  assert.ok(source.includes("{t('mcpTasks.empty')}"));
});

test('MCP Tasks load and cancellation errors are announced assertively', () => {
  assert.match(source, /className="error" role="alert" aria-live="assertive" aria-atomic="true" data-testid="mcp-tasks-error"/);
  assert.ok(source.includes('{error}'));
  assert.equal((source.match(/setError\(t\('mcpTasks\.cancelFailed'/g) ?? []).length, 2);
});

test('server-reported task progress uses a named determinate progressbar', () => {
  assert.match(source, /function progressValue\(task: McpTaskViewLike\): number \| null/);
  assert.ok(source.includes('task.progress === undefined || !Number.isFinite(task.progress)'));
  assert.ok(source.includes('Math.round(Math.max(0, Math.min(1, task.progress)) * 100)'));
  assert.ok(source.includes('{progressValue(task) !== null && ('));
  assert.ok(source.includes('role="progressbar"'));
  assert.ok(source.includes('aria-label={task.label}'));
  assert.ok(source.includes('aria-valuemin={0}'));
  assert.ok(source.includes('aria-valuemax={100}'));
  assert.ok(source.includes('aria-valuenow={progressValue(task) ?? 0}'));
  assert.ok(source.includes('aria-valuetext='));
  assert.ok(source.includes('task.progressMessage'));
  assert.ok(source.includes('data-testid={`mcp-task-progress-${task.key}`}'));
  assert.ok(source.includes('aria-hidden="true"'));
});

test('MCP Tasks progress is omitted when the server has not reported a finite value', () => {
  assert.ok(source.includes('if (task.progress === undefined || !Number.isFinite(task.progress)) return null;'));
  assert.ok(source.includes('{progressValue(task) !== null && ('));
});
