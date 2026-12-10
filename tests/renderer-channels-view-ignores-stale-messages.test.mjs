import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENT = path.join(
  REPO,
  'apps',
  'desktop',
  'src',
  'renderer',
  'components',
  'ChannelsView.tsx',
);

test('ChannelsView clears the prior transcript before paint and ignores stale message reads', () => {
  const source = fs.readFileSync(COMPONENT, 'utf8');

  assert.match(source, /useLayoutEffect/);
  assert.match(source, /const messageLoadGeneration = useRef\(0\);/);
  assert.match(source, /const selectedChannelGeneration = useRef\(0\);/);
  assert.match(
    source,
    /useLayoutEffect\(\(\) => \{\s*const selectionChanged = selectedIdForGeneration\.current !== selectedId;[\s\S]*?setMessages\(\[\]\);[\s\S]*?const requestId = \+\+messageLoadGeneration\.current;/,
    'a channel switch invalidates prior work and clears the previous transcript in a layout effect',
  );
  assert.match(
    source,
    /if \(messageLoadGeneration\.current !== requestId\) return;[\s\S]*?setMessages\(list\);/,
    'a late list response cannot replace the current channel transcript',
  );
  assert.match(
    source,
    /if \(messageLoadGeneration\.current === requestId\) \{\s*setError\(t\('channels\.loadError'\)\);/,
    'a stale read failure cannot surface as the current channel error',
  );
  assert.match(
    source,
    /if \(messageLoadGeneration\.current === requestId\) \{?\s*messageLoadGeneration\.current \+= 1;/,
    'effect cleanup invalidates a pending read on selection change or unmount',
  );
});

test('ChannelsView does not apply a send completion to a different channel selection', () => {
  const source = fs.readFileSync(COMPONENT, 'utf8');

  assert.match(source, /const selectionGeneration = selectedChannelGeneration\.current;/);
  assert.match(
    source,
    /if \(selectedChannelGeneration\.current !== selectionGeneration\) return;\s*\/\/ The user message \+ replies/,
    'a late send success cannot append to another channel transcript',
  );
  assert.match(
    source,
    /if \(selectedChannelGeneration\.current === selectionGeneration\) \{\s*setError\(err instanceof Error \? err\.message : t\('channels\.sendError'\)\);\s*setText\(body\);\s*\}/,
    'a late send failure cannot change another channel composer or error state',
  );
  assert.match(
    source,
    /if \(selectedChannelGeneration\.current === selectionGeneration\) \{\s*setSending\(false\);\s*\}/,
    'a stale send completion cannot clear the current channel sending state',
  );
});
