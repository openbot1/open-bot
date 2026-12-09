import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpTasksMonitorPanel.tsx', import.meta.url),
  'utf8',
);

test('MCP task timeout progressbar exposes its localized label to assistive technology', () => {
  assert.match(
    source,
    /role="progressbar"\s+aria-valuenow=\{progress\}\s+aria-valuemin=\{0\}\s+aria-valuemax=\{100\}\s+aria-label=\{t\('mcpMonitor\.progress', \{ percent: progress \}\)\}\s+title=\{t\('mcpMonitor\.progress', \{ percent: progress \}\)\}/,
    'the progressbar accessible name must match the existing localized progress description',
  );
});
