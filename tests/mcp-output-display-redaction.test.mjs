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
    assert.ok(source.includes('String(redactToolEventValue((err as Error).message))'));
    assert.ok(!source.includes('JSON.stringify(result, null, 2)'));
    assert.ok(!source.includes("{ message: task.error }"));
  }
});

test('MCP App bridge log and notification display redact iframe-provided values', () => {
  const source = read('../apps/desktop/src/renderer/components/McpAppsViewer.tsx');
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes('JSON.stringify(redactToolEventValue(payload)).slice(0, 200)'));
  assert.ok(source.includes('onNotify?.(String(redactToolEventValue(message)))'));
  assert.ok(source.includes('String(redactToolEventValue(w.message))'));
  assert.ok(!source.includes('JSON.stringify(payload).slice(0, 200)'));
  assert.ok(!source.includes('onNotify?.(message)'));
});


test('MCP App host redacts iframe notification/error text but leaves tool replies untouched', () => {
  const source = read('../apps/desktop/src/renderer/components/McpAppHostV13.tsx');
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes('onNotify?.(String(redactToolEventValue(message)), level)'));
  assert.ok(source.includes("setAppError(String(redactToolEventValue(typeof rec['message'] === 'string' ? rec['message'] : t('mcpAppsTasks.appError'))))"));
  assert.ok(source.includes("onNotify?.(String(redactToolEventValue(typeof payload['message'] === 'string' ? payload['message'] : '')), 'info')"));
  assert.ok(source.includes("reply(null, { code: -32603, message: String(redactToolEventValue(err instanceof Error ? err.message : err)) });"));
  assert.equal(source.split(".catch((err: unknown) => replyLegacy(null, String(redactToolEventValue(err instanceof Error ? err.message : err))));").length - 1, 2);
  assert.ok(source.includes("content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result) }]"));
});


test('MCP Apps Viewer sanitizes rejected tool and data bridge errors before replying to the frame', () => {
  const source = read('../apps/desktop/src/renderer/components/McpAppsViewer.tsx');
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes(".catch((err: unknown) => reply(null, String(redactToolEventValue(err instanceof Error ? err.message : 'Tool call failed.'))));"));
  assert.ok(source.includes(".catch((err: unknown) => reply(null, String(redactToolEventValue(err instanceof Error ? err.message : 'Data request failed.'))));"));
  assert.doesNotMatch(source, /reply\(null, err instanceof Error \? err\.message/);
  assert.match(source, /\.then\(\(result\) => reply\(\{ text: result \}\)\)/,
    'successful tool result text remains unchanged');
});


test('A2A persistence error banner redacts credential-like error text before display', () => {
  const source = read('../apps/desktop/src/renderer/components/A2aPersistAlert.tsx');
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes("String(redactToolEventValue(status.lastError ?? t('a2a.persistUnknownError')))"));
  assert.ok(!source.includes("error: status.lastError ?? t('a2a.persistUnknownError')"));
});
