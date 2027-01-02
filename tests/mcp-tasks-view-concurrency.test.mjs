import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpTasksView.tsx', import.meta.url),
  'utf8',
);

const refreshStart = source.indexOf('const refresh = useCallback(async () => {');
const refreshEnd = source.indexOf('\n  }, [t]);', refreshStart);
const refreshSource = source.slice(refreshStart, refreshEnd);

const cancelStart = source.indexOf('const cancelTask = async (task: McpTaskViewLike) => {');
const cancelEnd = source.indexOf('\n  };', cancelStart);
const cancelSource = source.slice(cancelStart, cancelEnd);

test('MCP Tasks applies only the newest mounted list refresh', () => {
  assert.ok(source.includes('const refreshRequestRef = useRef(0);'));
  assert.ok(source.includes('const mountedRef = useRef(false);'));
  assert.ok(refreshSource.includes('const requestId = ++refreshRequestRef.current;'));
  assert.ok(refreshSource.includes(
    'const isCurrent = () => mountedRef.current && refreshRequestRef.current === requestId;',
  ));
  assert.match(refreshSource, /const next = await window\.openBot\.listMcpTasks\(\);\s*if \(!isCurrent\(\)\) return;\s*if \(!Array\.isArray\(next\)\)/);
  assert.match(refreshSource, /catch \(err\) \{\s*if \(!isCurrent\(\)\) return;/);
  assert.match(refreshSource, /finally \{\s*if \(isCurrent\(\)\) setLoading\(false\);\s*\}/);
  assert.ok(refreshSource.includes("setError('');"), 'a successful current snapshot clears an old error');
});

test('MCP Tasks push updates invalidate any older in-flight list read', () => {
  assert.match(
    source,
    /onMcpTasksChanged\(\(next\) => \{\s*if \(!mountedRef\.current\) return;\s*\/\/[^\n]*\s*refreshRequestRef\.current \+= 1;\s*setTasks\(next\);\s*setError\(''\);\s*setLoading\(false\);\s*\}\)/,
  );
  assert.match(
    source,
    /mountedRef\.current = false;\s*refreshRequestRef\.current \+= 1;/,
    'unmount invalidates pending refreshes',
  );
});

test('MCP Tasks cancellation is single-flight and exposes a consistent busy state', () => {
  assert.ok(source.includes('const cancelInFlightRef = useRef(false);'));
  assert.ok(cancelSource.includes(
    "if (cancelInFlightRef.current || typeof window.openBot.cancelMcpTask !== 'function') return;",
  ));
  assert.ok(cancelSource.includes('cancelInFlightRef.current = true;'));
  assert.ok(cancelSource.includes('cancelInFlightRef.current = false;'));
  assert.ok(cancelSource.includes('if (mountedRef.current) setBusyKey(null);'));
  assert.ok(source.includes('disabled={busyKey !== null}'));
  assert.ok(!source.includes('disabled={busyKey === task.key}'));
});

test('MCP Tasks does not update UI state after an in-flight cancellation unmounts', () => {
  assert.ok(cancelSource.includes('if (mountedRef.current) await refresh();'));
  assert.ok(cancelSource.includes('if (mountedRef.current) {'));
  assert.ok(cancelSource.includes('if (mountedRef.current) setBusyKey(null);'));
});
