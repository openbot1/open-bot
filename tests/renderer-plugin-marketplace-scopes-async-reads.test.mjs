import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/PluginMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Plugin Marketplace publishes the catalog bundle only from the newest mounted load', () => {
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadGeneration\.current/);
  assert.match(source, /!mountedRef\.current \|\| requestId !== loadGeneration\.current/);
  assert.match(source, /if \(ups\) setUpdates\(ups\);[\s\S]*?if \(deps\) setDepChecks\(deps\);[\s\S]*?if \(q\) setQueue\(q\)/);
});

test('Plugin Marketplace load errors and loading completion are guarded against stale responses', () => {
  assert.match(source, /catch \(err\) \{\s*if \(!mountedRef\.current \|\| requestId !== loadGeneration\.current\) return;/);
  assert.match(source, /if \(mountedRef\.current && requestId === loadGeneration\.current\) setLoading\(false\)/);
});

test('Plugin Marketplace permission reviews stay with the currently selected plugin', () => {
  assert.match(source, /const reviewGeneration = useRef\(0\)/);
  assert.match(source, /entry\.id !== selectedIdRef\.current/);
  assert.match(source, /setReview\(null\);/);
});

test('Plugin Marketplace invalidates catalog and permission-review reads on unmount', () => {
  assert.match(source, /mountedRef\.current = false;\s*loadGeneration\.current \+= 1;\s*reviewGeneration\.current \+= 1;/);
  assert.match(source, /selectedIdRef\.current = entry\.id/);
});
