import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/CodingV4SubagentTree.tsx', import.meta.url),
  'utf8',
);

test('Coding V4 disclosure uses a native button with an accessible expanded state', () => {
  const disclosure = source.match(
    /<button[\\s\\S]*?aria-expanded=\\{!isCollapsed\\}[\\s\\S]*?<\\/button>/,
  );
  assert.ok(disclosure, 'expected a disclosure button');
  assert.match(disclosure[0], /aria-controls=\\{childrenId\\}/);
  assert.match(disclosure[0], /aria-label=\\{t\\(/);
  assert.match(disclosure[0], /onClick=\\{\\(\\) => toggle\\(node\\.id\\)\\}/);
  assert.match(source, /<ul[\\s\\S]*?id=\\{childrenId\\}[\\s\\S]*?hidden=\\{isCollapsed\\}/);
  assert.match(source, /node\\.children\\.map\\(\\(child\\) => renderNode\\(child\\)\\)/);
});

test('task selection and disclosure are separate keyboard-operable buttons', () => {
  const selectButton = source.match(
    /<button[\\s\\S]*?onClick=\\{\\(\\) => select\\(node\\.id\\)\\}[\\s\\S]*?<\\/button>/,
  );
  assert.ok(selectButton, 'expected a task-selection button');
  assert.match(selectButton[0], /aria-pressed=\\{selectedId === node\\.id\\}/);
  assert.doesNotMatch(selectButton[0], /aria-expanded|toggle\\(/);
  assert.doesNotMatch(source, /<span[^>]*onClick=/);
});

test('disclosure labels are localized for each task title', () => {
  assert.match(source, /isCollapsed \\? 'codingV4\\.expandTask' : 'codingV4\\.collapseTask'/);
  assert.match(source, /title: node\\.title/);
});
