import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/A2aTaskBoardV29Panel.tsx', import.meta.url),
  'utf8',
);

test('A2A task board details disclose their state and reference persistent task-specific regions', () => {
  assert.ok(source.includes("import { useId, useMemo, useState } from 'react'"));
  assert.ok(source.includes('const taskDetailsBaseId = useId();'));
  assert.ok(source.includes('const detailsId = `${taskDetailsBaseId}-task-${encodeURIComponent(task.taskId)}`;'));
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes('aria-controls={detailsId}'));
  assert.ok(source.includes('id={detailsId}'));
  assert.ok(source.includes('hidden={!isOpen}'));
  assert.ok(source.includes("style={{ display: isOpen ? 'block' : 'none' }}"));
  assert.ok(!source.includes('{isOpen && ('));
});

test('A2A task detail region preserves task metadata and answer/cancel actions', () => {
  for (const snippet of [
    'setExpanded(isOpen ? null : task.taskId)',
    "t('fleet.v29.taskId')",
    "t('fleet.v29.peer')",
    "t('fleet.v29.delegatedBy')",
    'task.costUsd.toFixed(4)',
    'task.lastLatencyMs',
    'task.progressEvents',
    'task.partialText',
    'task.inputQuestion',
    'value={expanded === task.taskId ? answer : \'\'}',
    'setExpanded(task.taskId)',
    'onProvideInput(task.taskId, answer.trim())',
    'onCancelTask(task.taskId)',
    'onNextPage(view.nextCursor as string)',
  ]) {
    assert.ok(source.includes(snippet), 'existing A2A board behavior missing: ' + snippet);
  }
  assert.ok(source.includes('role="meter"'));
  assert.ok(source.includes('aria-valuenow={Math.round(task.progress * 100)}'));
});
