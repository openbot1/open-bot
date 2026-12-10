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
  'TraceView.tsx',
);

test('TraceView ignores stale list and detail requests', () => {
  const source = fs.readFileSync(COMPONENT, 'utf8');

  assert.match(source, /const listRequestId = useRef\(0\)/, 'list refreshes have a generation counter');
  assert.match(source, /listRequestId\.current === requestId/, 'only the current list response can update state');
  assert.match(source, /if \(isCurrent\(\)\) setLoading\(false\)/, 'stale list completion cannot clear current loading state');

  assert.match(source, /const detailRequestId = useRef\(0\)/, 'detail loads have a generation counter');
  assert.match(source, /detailRequestId\.current === requestId/, 'only the current detail response can update state');
  assert.match(source, /if \(isCurrent\(\)\) setDetailLoading\(false\)/, 'stale detail completion cannot clear current loading state');

  assert.match(source, /mountedRef\.current = false;[\s\S]*?listRequestId\.current \+= 1;[\s\S]*?detailRequestId\.current \+= 1;/, 'unmount invalidates pending requests');
  assert.match(source, /useLayoutEffect\([\s\S]*?setSelected\(null\);[\s\S]*?setTraces\(\[\]\);[\s\S]*?setLoading\(true\);[\s\S]*?setError\(''\);[\s\S]*?\}, \[botId\]\);/, 'changing bot clears stale list, detail and error before paint while marking the new list loading');
  assert.match(source, /detailRequestId\.current \+= 1;[\s\S]*?setDetailLoading\(false\);[\s\S]*?setSelected\(null\);/, 'returning to the list invalidates pending detail loads');
});
