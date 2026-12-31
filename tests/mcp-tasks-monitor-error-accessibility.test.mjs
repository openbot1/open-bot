import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpTasksMonitorPanel.tsx', import.meta.url),
  'utf8',
);

test('MCP Tasks Monitor operation failures are exposed as assertive atomic alerts', () => {
  assert.match(
    source,
    /<p className="error" role="alert" aria-live="assertive" aria-atomic="true" data-testid="mcp-monitor-error">\s*\{error\}\s*<\/p>/,
  );
});

test('MCP Tasks Monitor load and cancellation failures use the shared announced error surface', () => {
  assert.ok(source.includes("setError(t('mcpMonitor.loadError'))"));
  assert.ok(source.includes("setError(t('mcpMonitor.cancelFailed', { message: String(redactToolEventValue((err as Error).message)) }))"));
});
