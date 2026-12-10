import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/CodingV4SubagentTree.tsx', import.meta.url),
  'utf8',
);

test('Coding V4 disclosure uses a native button with an accessible expanded state', () => {
  const expandedAt = source.indexOf('aria-expanded={!isCollapsed}');
  assert.notEqual(expandedAt, -1, 'expected an aria-expanded disclosure control');
  const disclosureStart = source.lastIndexOf('<button', expandedAt);
  const disclosureEnd = source.indexOf('</button>', expandedAt);
  assert.ok(disclosureStart >= 0 && disclosureEnd > expandedAt);
  const disclosure = source.slice(disclosureStart, disclosureEnd + '</button>'.length);
  assert.ok(disclosure.includes('aria-controls={childrenId}'));
  assert.ok(disclosure.includes('aria-label={t('));
  assert.ok(disclosure.includes('onClick={() => toggle(node.id)}'));
  assert.ok(source.includes('id={childrenId}'));
  assert.ok(source.includes('hidden={isCollapsed}'));
  assert.ok(source.includes('node.children.map((child) => renderNode(child))'));
});

test('task selection and disclosure are separate keyboard-operable buttons', () => {
  const selectAt = source.indexOf('onClick={() => select(node.id)}');
  assert.notEqual(selectAt, -1, 'expected a task-selection button');
  const selectStart = source.lastIndexOf('<button', selectAt);
  const selectEnd = source.indexOf('</button>', selectAt);
  assert.ok(selectStart >= 0 && selectEnd > selectAt);
  const selectButton = source.slice(selectStart, selectEnd + '</button>'.length);
  assert.ok(selectButton.includes('aria-pressed={selectedId === node.id}'));
  assert.ok(!selectButton.includes('aria-expanded'));
  assert.ok(!selectButton.includes('toggle('));
  assert.ok(!source.includes('<span onClick='));
});

test('disclosure labels are localized for each task title', () => {
  assert.ok(source.includes("'codingV4.expandTask'"));
  assert.ok(source.includes("'codingV4.collapseTask'"));
  assert.ok(source.includes('title: node.title'));
});
