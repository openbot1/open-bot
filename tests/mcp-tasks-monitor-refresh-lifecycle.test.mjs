import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpTasksMonitorPanel.tsx', import.meta.url),
  'utf8',
);

test('MCP Tasks monitor refreshes are last-request-wins and ignore completions after unmount', () => {
  assert.ok(source.includes('const refreshGeneration = useRef(0);'));
  assert.ok(source.includes('const requestId = ++refreshGeneration.current;'));
  assert.ok(source.includes('mountedRef.current && refreshGeneration.current === requestId'));
  assert.ok(source.includes('if (isCurrent()) setTasks(next);'));
  assert.ok(source.includes('if (isCurrent()) setLoading(false);'));
  assert.ok(source.includes('refreshGeneration.current += 1;'));
});

test('MCP Tasks push snapshots invalidate older list reads', () => {
  const pushStart = source.indexOf('return window.openBot.onMcpTasksChanged((next) => {');
  const pushEnd = source.indexOf('\n    });', pushStart);
  assert.ok(pushStart >= 0 && pushEnd > pushStart, 'push listener is present');
  const push = source.slice(pushStart, pushEnd);
  assert.ok(push.includes('refreshGeneration.current += 1;'));
  assert.ok(push.includes('setTasks(next);'));
});

test('MCP Tasks monitor errors clear only when a current refresh starts or a push arrives', () => {
  assert.ok(source.includes("setError('');"));
  assert.ok(source.includes("if (isCurrent()) setError(t('mcpMonitor.loadError'));"));
});
