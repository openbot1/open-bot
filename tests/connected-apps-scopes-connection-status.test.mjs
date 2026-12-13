import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/settings/useConnectedApps.ts', import.meta.url),
  'utf8',
);

test('Composio connection-status checks publish only the newest mounted account/config snapshot', () => {
  assert.match(source, /const composioConnectionGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+composioConnectionGeneration\.current/);
  assert.match(source, /requestId !== composioConnectionGeneration\.current/);
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== composioConnectionGeneration\.current\) return;/);
  assert.match(source, /if \(mountedRef\.current && requestId === composioConnectionGeneration\.current\)/);
});

test('Composio config and account changes invalidate prior connection-status snapshots', () => {
  assert.match(source, /const invalidateComposioConnectionStatus = \(\) => \{/);
  assert.match(source, /if \(next\) \{\s*setComposioState\(next\);[\s\S]*?invalidateComposioConnectionStatus\(\);/);
  assert.match(source, /setComposioUserIdDraft\(''\);\s*\/\/ Changing the user ID changes the account; discard any old status request\.\s*invalidateComposioConnectionStatus\(\)/);
  assert.match(source, /\/\/ Returning to 'local-user' changes the account; discard old status\.\s*invalidateComposioConnectionStatus\(\)/);
});

test('Composio connection-status request is invalidated when the hook unmounts', () => {
  assert.match(
    source,
    /composioPollLoadGeneration\.current \+= 1;\s*composioConnectionGeneration\.current \+= 1;/,
  );
});

test('Composio status invalidation clears stale account-specific checking/error UI', () => {
  assert.match(source, /setComposioConnectionStatus\(null\);\s*setComposioConnectionChecking\(false\);\s*setComposioConnectionError\(''\)/);
});
