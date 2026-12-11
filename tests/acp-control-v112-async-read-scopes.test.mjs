import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AcpControlCenterView.tsx', import.meta.url),
  'utf8',
);

test('ACP snapshot refresh publishes only the newest mounted response', () => {
  assert.match(source, /const snapshotLoadGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== snapshotLoadGeneration\.current/);
  assert.match(source, /if \(mountedRef\.current && requestId === snapshotLoadGeneration\.current\) setLoading\(false\)/);
});

test('ACP discovery publishes only the newest mounted result', () => {
  assert.match(source, /const discoveryGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== discoveryGeneration\.current/);
  assert.match(source, /if \(mountedRef\.current && requestId === discoveryGeneration\.current\) setDiscovering\(false\)/);
});

test('ACP usage history and reports are independently latest-wins per agent', () => {
  assert.match(source, /const historyGeneration = useRef<Record<string, number>>\(\{\}\)/);
  assert.match(source, /const reportGeneration = useRef<Record<string, number>>\(\{\}\)/);
  assert.match(source, /requestId !== historyGeneration\.current\[agentId\]/);
  assert.match(source, /requestId !== reportGeneration\.current\[agentId\]/);
});

test('ACP async reads are invalidated when the view unmounts', () => {
  assert.match(
    source,
    /mountedRef\.current = false;\s*snapshotLoadGeneration\.current \+= 1;\s*discoveryGeneration\.current \+= 1;/,
  );
  assert.match(source, /historyGeneration\.current\[agentId\] \+= 1/);
  assert.match(source, /reportGeneration\.current\[agentId\] \+= 1/);
  // Parent #202's error alert is retained.
  assert.match(source, /role="alert" data-testid="acp-control-error"/);
});
