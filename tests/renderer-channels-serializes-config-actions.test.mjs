import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ChannelsView.tsx', import.meta.url),
  'utf8',
);

test('ChannelsView channel and roster mutations share a serialized promise queue', () => {
  assert.match(source, /const mutationQueue = useRef<Promise<void>>\(Promise\.resolve\(\)\)/);
  assert.match(source, /const runChannelMutation = \(operation: \(\) => Promise<void>\): Promise<void> =>/);
  assert.match(source, /mutationQueue\.current\.then\(execute, execute\)/);
  const names = ['createChannel','updateSelected','addBot','removeBot','moveBot','deleteChannel'];
  for (const name of names) {
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start >= 0, `expected ${name}`);
    const next = source.indexOf('\n  function ', start + 10);
    const nextAsync = source.indexOf('\n  async function ', start + 10);
    const ends = [next,nextAsync].filter(i=>i>=0);
    const end = ends.length ? Math.min(...ends) : source.length;
    const handler = source.slice(start, end);
    assert.match(handler, /runChannelMutation\(/);
  }
});

test('queued channel mutations stop starting after unmount and list reloads are generation guarded', () => {
  assert.match(source, /mountedRef\.current = false;\s*channelLoadGeneration\.current \+= 1;/);
  assert.match(source, /if \(!mountedRef\.current\) return;\s*const requestId = \+\+channelLoadGeneration\.current/);
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== channelLoadGeneration\.current\) return;/);
  assert.match(source, /if \(mountedRef\.current && requestId === channelLoadGeneration\.current\)/);
});

test('ChannelsView keeps parent message and selected-channel generations', () => {
  assert.match(source, /messageLoadGeneration\.current/);
  assert.match(source, /selectedChannelGeneration\.current/);
  assert.match(source, /if \(selectedChannelGeneration\.current !== selectionGeneration\) return;/);
});

test('all channel-configuration controls disable while the mutation queue is pending', () => {
  assert.match(source, /disabled=\{mutationPending > 0\}/);
  assert.match(source, /mutationPending > 0/);
});

test('Channels configuration controls disable while mutations are pending', () => {
  assert.match(source, /disabled=\{mutationPending > 0\}/);
  assert.match(source, /disabled=\{mutationPending > 0 \|\| newName\.trim\(\) === ''\}/);
  assert.match(source, /disabled=\{mutationPending > 0 \|\| addBotId === ''\}/);
  assert.match(source, /disabled=\{mutationPending > 0 \|\| moveBotId === '' \|\| moveToId === ''\}/);
  assert.match(source, /disabled=\{mutationPending > 0\}\s*onChange=/);
});

test('Channels delete confirmation uses the same queued mutation helper', () => {
  assert.match(source, /async function deleteChannel\(target: ChannelView\): Promise<void> \{\s*await runChannelMutation/);
  assert.match(source, /if \(target\) void deleteChannel\(target\)/);
});
