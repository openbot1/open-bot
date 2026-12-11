import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/GroupView.tsx', import.meta.url),
  'utf8',
);

test('GroupView scopes message IPC results to the selected group and newest request', () => {
  assert.match(source, /const groupMessagesRequestGeneration = useRef\(0\)/);
  assert.match(source, /if \(groupId !== selectedGroupIdRef\.current\) return;\s*const requestId = \+\+groupMessagesRequestGeneration\.current/);
  assert.match(source, /requestId !== groupMessagesRequestGeneration\.current \|\| groupId !== selectedGroupIdRef\.current/);
  assert.match(source, /requestId === groupMessagesRequestGeneration\.current && groupId === selectedGroupIdRef\.current/);
});

test('GroupView invalidates message and list reads on selection changes and unmount', () => {
  assert.match(source, /groupMessagesRequestGeneration\.current \+= 1;\s*setMessages\(\[\]\)/);
  assert.match(source, /groupListRequestGeneration\.current \+= 1;/);
});

test('GroupView ignores late status polls and dismissals from a previous group', () => {
  assert.match(source, /const groupStatusRequestGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== groupStatusRequestGeneration\.current \|\| groupId !== selectedGroupIdRef\.current/);
  assert.match(source, /if \(groupId !== selectedGroupIdRef\.current\) return;\s*setInterrupted/);
  assert.match(source, /window\.clearInterval\(timer\);\s*groupStatusRequestGeneration\.current \+= 1;/);
});

test('GroupView retry refreshes messages for the currently selected group', () => {
  assert.match(source, /await loadGroups\(\);\s*const currentGroupId = selectedGroupIdRef\.current;\s*if \(currentGroupId\) await loadMessages\(currentGroupId\)/);
  assert.match(source, /selectedGroupIdRef\.current = selectedId;/);
  // PR #197's attachment-validation alert is retained in this stacked child.
  assert.match(source, /data-testid="group-attach-notice" role="alert"/);
});
