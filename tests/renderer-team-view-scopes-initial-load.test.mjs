import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/TeamView.tsx', import.meta.url),
  'utf8',
);

test('TeamView initial team/shared-bot pair only publishes from the current mounted load', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadGeneration\.current/);
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== loadGeneration\.current\) return;/);
});

test('TeamView workspace, service-account and NO_STORAGE reads share the same load generation', () => {
  assert.match(source, /getTeamWorkspace'\);\s*if \(!mountedRef\.current \|\| requestId !== loadGeneration\.current\) return;/);
  assert.match(source, /listServiceAccounts',\s*\);\s*if \(!mountedRef\.current \|\| requestId !== loadGeneration\.current\) return;/);
  assert.match(source, /getVaultNoStorage'\);\s*if \(!mountedRef\.current \|\| requestId !== loadGeneration\.current\) return;/);
});

test('TeamView stale load failures and loading completion are ignored', () => {
  assert.match(source, /catch \(e\) \{\s*if \(!mountedRef\.current \|\| requestId !== loadGeneration\.current\) return;\s*setError/);
  assert.match(source, /if \(mountedRef\.current && requestId === loadGeneration\.current\) setLoading\(false\)/);
});

test('TeamView cleanup invalidates pending initial reads on unmount', () => {
  assert.match(source, /mountedRef\.current = false;\s*loadGeneration\.current \+= 1;/);
});
