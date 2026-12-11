import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/settings/useConnectedApps.ts', import.meta.url),
  'utf8',
);

test('Connected Apps list loader only publishes the newest mounted request', () => {
  assert.match(source, /const appsLoadGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== appsLoadGeneration\.current/);
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== appsLoadGeneration\.current\) return;/);
});

test('Composio state loader guards stale success/error/loading completion', () => {
  assert.match(source, /const composioLoadGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== composioLoadGeneration\.current/);
  assert.match(source, /if \(mountedRef\.current && requestId === composioLoadGeneration\.current && showLoading\) setComposioLoading\(false\)/);
});

test('Composio polling-status loader guards stale success/error/loading completion', () => {
  assert.match(source, /const composioPollLoadGeneration = useRef\(0\)/);
  assert.match(source, /requestId !== composioPollLoadGeneration\.current/);
  assert.match(source, /if \(mountedRef\.current && requestId === composioPollLoadGeneration\.current && showLoading\) setComposioPollLoading\(false\)/);
});

test('Connected Apps invalidates all initial/retry loaders when the hook unmounts', () => {
  assert.match(
    source,
    /mountedRef\.current = false;\s*appsLoadGeneration\.current \+= 1;\s*composioLoadGeneration\.current \+= 1;\s*composioPollLoadGeneration\.current \+= 1;/,
  );
});
