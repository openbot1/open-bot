import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/BotMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Bot Marketplace version history is guarded independently per entry', () => {
  assert.match(source, /const versionsGeneration = useRef<Record<string, number>>\(\{\}\)/);
  assert.match(source, /const requestId = \(versionsGeneration\.current\[entry\.id\] \?\? 0\) \+ 1/);
  assert.match(source, /versionsGeneration\.current\[entry\.id\] = requestId/);
  assert.match(source, /requestId === versionsGeneration\.current\[entry\.id\]/);
});

test('closing an entry history panel invalidates its pending response', () => {
  assert.match(source, /if \(expandedVersionsId === entry\.id\) \{\s*versionsGeneration\.current\[entry\.id\] = \(versionsGeneration\.current\[entry\.id\] \?\? 0\) \+ 1;\s*setExpandedVersionsId\(null\);/);
  assert.match(source, /if \(isCurrent\(\) && versions\)/);
  assert.match(source, /catch \{\s*if \(isCurrent\(\)\) setVersionsByEntry/);
});

test('unmount invalidates outstanding per-entry version-history requests', () => {
  assert.match(source, /mountedRef\.current = false;\s*catalogLoadGeneration\.current \+= 1;\s*searchGeneration\.current \+= 1;\s*for \(const entryId of Object\.keys\(versionsGeneration\.current\)\)/);
});

test('existing Bot Marketplace catalog/search query-scoped guards remain intact', () => {
  assert.match(source, /searchParamsRef\.current = \{ query, category, sort \}/);
  assert.match(source, /requestParams\.query !== searchParamsRef\.current\.query/);
  assert.match(source, /requestParams\.category !== searchParamsRef\.current\.category/);
  assert.match(source, /requestParams\.sort !== searchParamsRef\.current\.sort/);
});
