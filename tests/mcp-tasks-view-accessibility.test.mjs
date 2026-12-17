import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(
  path.join(repo, 'apps/desktop/src/renderer/components/McpTasksView.tsx'),
  'utf8',
);

test('MCP Tasks loading and empty states are exposed as polite status updates', () => {
  assert.match(source, /role="status"[\s\S]*?aria-live="polite"[\s\S]*?aria-atomic="true"[\s\S]*?data-testid="mcp-tasks-loading"/);
  assert.match(source, /role="status"[\s\S]*?aria-live="polite"[\s\S]*?aria-atomic="true"[\s\S]*?data-testid="mcp-tasks-empty"/);
  assert.match(source, /data-testid="mcp-tasks-loading"[\s\S]*?\{t\('mcpTasks\.loading'\)\}/);
  assert.match(source, /data-testid="mcp-tasks-empty"[\s\S]*?\{t\('mcpTasks\.empty'\)\}/);
});

test('MCP Tasks request and cancellation errors are announced assertively', () => {
  assert.match(source, /className="error"[\s\S]*?role="alert"[\s\S]*?aria-atomic="true"[\s\S]*?data-testid="mcp-tasks-error"/);
  assert.match(source, /data-testid="mcp-tasks-error"[\s\S]*?\{error\}/);
});

test('Reported task progress uses a named determinate progressbar', () => {
  assert.match(source, /function progressValue\(task: McpTaskViewLike\): number \| null/);
  assert.match(source, /if \(task\.progress === undefined\) return null/);
  assert.match(source, /Math\.round\(Math\.max\(0, Math\.min\(1, task\.progress\)\) \* 100\)/);
  assert.match(source, /\{progressValue\(task\) !== null && \(/);
  assert.match(source, /role="progressbar"/);
  assert.match(source, /aria-label=\{task\.label\}/);
  assert.match(source, /aria-valuemin=\{0\}/);
  assert.match(source, /aria-valuemax=\{100\}/);
  assert.match(source, /aria-valuenow=\{progressValue\(task\) \?\? 0\}/);
  assert.match(source, /aria-valuetext=\{/);
  assert.match(source, /data-testid=\{`mcp-task-progress-\$\{task\.key\}`\}/);
  assert.match(source, /width: `\$\{progressValue\(task\) \?\? 0\}%`/);
  assert.match(source, /aria-hidden="true"/);
});


test('MCP task progress ignores non-finite values', () => {
  assert.ok(
    source.includes('task.progress === undefined || !Number.isFinite(task.progress)'),
    'non-finite progress must not produce invalid ARIA or CSS values',
  );
});
