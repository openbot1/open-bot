import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('MCP Tasks results and errors are redacted before display in both task views', () => {
  for (const path of [
    '../apps/desktop/src/renderer/components/McpTasksView.tsx',
    '../apps/desktop/src/renderer/components/McpTasksMonitorPanel.tsx',
  ]) {
    const source = read(path);
    assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
    assert.ok(source.includes('const safeResult = redactToolEventValue(result);'));
    assert.ok(source.includes('JSON.stringify(safeResult, null, 2)'));
    assert.ok(source.includes('String(redactToolEventValue(task.error))'));
    assert.ok(!source.includes('JSON.stringify(result, null, 2)'));
    assert.ok(!source.includes("{ message: task.error }"));
  }
});

test('MCP App bridge log and notification display redact iframe-provided values', () => {
  const source = read('../apps/desktop/src/renderer/components/McpAppsViewer.tsx');
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes('JSON.stringify(redactToolEventValue(payload)).slice(0, 200)'));
  assert.ok(source.includes('onNotify?.(String(redactToolEventValue(message)))'));
  assert.ok(!source.includes('JSON.stringify(payload).slice(0, 200)'));
  assert.ok(!source.includes('onNotify?.(message)'));
});
