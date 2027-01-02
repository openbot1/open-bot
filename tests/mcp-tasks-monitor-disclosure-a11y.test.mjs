import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpTasksMonitorPanel.tsx', import.meta.url),
  'utf8',
);

test('MCP task result details expose expanded state and a persistent task-specific region', () => {
  assert.ok(source.includes("import { useCallback, useEffect, useId, useRef, useState } from 'react'"));
  assert.ok(source.includes('const disclosureBaseId = useId();'));
  assert.ok(source.includes('const detailsId = `${disclosureBaseId}-task-${encodeURIComponent(key)}`;'));
  assert.ok(source.includes("task.status === 'completed' && task.result !== undefined && ("));
  assert.ok(source.includes('aria-expanded={expanded}'));
  assert.ok(source.includes("aria-label={`${expanded ? t('mcpMonitor.hideDetails') : t('mcpMonitor.details')}: ${task.label}`}"));
  assert.ok(!source.includes('(task.status === \'completed\' || task.error) && ('));
  assert.ok(source.includes("task.error !== undefined && task.error !== ''"));
  assert.ok(source.includes('aria-controls={detailsId}'));
  assert.ok(source.includes('id={detailsId}'));
  assert.ok(source.includes("hidden={!expanded || task.status !== 'completed' || task.result === undefined}"));
  assert.ok(source.includes("style={{ display: expanded && task.status === 'completed' && task.result !== undefined ? 'block' : 'none' }"));
  assert.ok(!source.includes('{expanded && task.status === \'completed\' && task.result !== undefined && ('));
});

test('MCP monitor keeps result formatting lazy and preserves task safeguards/actions', () => {
  for (const snippet of [
    'expanded && task.status === \'completed\' && task.result !== undefined ? (',
    'formatResult(task.result)',
    'redactToolEventValue(task.error)',
    'isMcpTaskActive(task)',
    'mcpTaskProgress(task, now)',
    'onClick={() => void cancelTask(task)}',
    'data-testid={`mcp-monitor-cancel-${task.key}`}',
    'onClick={() => setExpandedKey(expanded ? null : key)}',
    'task.workspaceDir}:${task.key}',
  ]) {
    assert.ok(source.includes(snippet), 'existing MCP monitor behavior missing: ' + snippet);
  }
});
