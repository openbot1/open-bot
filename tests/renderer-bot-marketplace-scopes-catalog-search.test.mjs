import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/BotMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Bot Marketplace catalog/workspace metadata publishes only the newest mounted snapshot', () => {
  assert.match(source, /const catalogLoadGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== catalogLoadGeneration\.current/);
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== catalogLoadGeneration\.current\) return;/);
});

test('Bot Marketplace search results are scoped to query, category, sort, and latest request', () => {
  assert.match(source, /const searchGeneration = useRef\(0\)/);
  assert.match(source, /requestParams\.query !== searchParamsRef\.current\.query/);
  assert.match(source, /requestParams\.category !== searchParamsRef\.current\.category/);
  assert.match(source, /requestParams\.sort !== searchParamsRef\.current\.sort/);
  assert.match(source, /requestId !== searchGeneration\.current/);
});

test('Bot Marketplace stale search failures/finally cannot replace current search state', () => {
  assert.match(source, /catch \(err\) \{[\s\S]*?requestId !== searchGeneration\.current[\s\S]*?setError/);
  assert.match(source, /requestId === searchGeneration\.current[\s\S]*?setLoading\(false\)/);
});

test('Bot Marketplace invalidates both catalog and search reads on effect cleanup/unmount', () => {
  assert.match(source, /mountedRef\.current = false;\s*catalogLoadGeneration\.current \+= 1;\s*searchGeneration\.current \+= 1;/);
  assert.match(source, /catalogLoadGeneration\.current \+= 1;\s*\};\s*\}, \[loadCatalog\]\);/);
  assert.match(source, /searchGeneration\.current \+= 1;\s*\};\s*\}, \[search\]\);/);
});
