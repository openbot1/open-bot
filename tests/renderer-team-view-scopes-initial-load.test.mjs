import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/TeamView.tsx', import.meta.url),
  'utf8',
);

test('TeamView initial team/shared-bot pair only publishes from the current mounted load', () => {
  assert.ok(source.includes('const mountedRef = useRef(false)'));
  assert.ok(source.includes('const loadGeneration = useRef(0)'));
  assert.ok(source.includes('const requestId = ++loadGeneration.current'));
  assert.ok(source.includes('if (!mountedRef.current || requestId !== loadGeneration.current) return;'));
});

test('TeamView workspace, service-account and NO_STORAGE reads share the same load generation', () => {
  assert.ok(source.includes("'getTeamWorkspace');\n      if (!mountedRef.current || requestId !== loadGeneration.current) return;"));
  assert.ok(source.includes("'listServiceAccounts',\n      );\n      if (!mountedRef.current || requestId !== loadGeneration.current) return;"));
  assert.ok(source.includes("'getVaultNoStorage');\n      if (!mountedRef.current || requestId !== loadGeneration.current) return;"));
});

test('TeamView stale load failures and loading completion are ignored', () => {
  assert.ok(source.includes('if (!mountedRef.current || requestId !== loadGeneration.current) return;\n      setError'));
  assert.ok(source.includes('if (mountedRef.current && requestId === loadGeneration.current) setLoading(false)'));
});

test('TeamView cleanup invalidates pending initial reads on unmount', () => {
  assert.ok(source.includes('mountedRef.current = false;\n      loadGeneration.current += 1;'));
});
