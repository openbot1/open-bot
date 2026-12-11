import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/BotMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Bot Marketplace catalog, collections and fleet reads are mounted/latest-wins', () => {
  assert.match(source, /const catalogGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+catalogGeneration\.current/);
  assert.match(source, /requestId === catalogGeneration\.current/);
  assert.match(source, /if \(!mountedRef\.current\) return;/);
});

test('Bot Marketplace search ignores stale results, errors and loading completion', () => {
  assert.match(source, /const searchGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+searchGeneration\.current/);
  assert.match(source, /requestId === searchGeneration\.current/);
  assert.match(source, /if \(isCurrent\(\)\) setError/);
  assert.match(source, /if \(isCurrent\(\)\) setLoading\(false\)/);
});

test('Bot Marketplace version history loads are independently scoped per entry', () => {
  assert.match(source, /const versionsGeneration = useRef<Record<string, number>>\(\{\}\)/);
  assert.match(source, /versionsGeneration\.current\[entry\.id\] = requestId/);
  assert.match(source, /requestId === versionsGeneration\.current\[entry\.id\]/);
  assert.match(source, /if \(isCurrent\(\) && versions\)/);
});

test('Bot Marketplace unmount invalidates all outstanding read generations', () => {
  assert.match(source, /mountedRef\.current = false;\s*catalogGeneration\.current \+= 1;\s*searchGeneration\.current \+= 1;/);
  assert.match(source, /for \(const entryId of Object\.keys\(versionsGeneration\.current\)\)/);
});
