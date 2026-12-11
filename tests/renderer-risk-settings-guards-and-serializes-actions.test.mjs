import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/RiskSettingsSection.tsx', import.meta.url),
  'utf8',
);

test('Risk settings reads use mounted/latest-wins request generations', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadGeneration\.current/);
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== loadGeneration\.current\) return;/);
  assert.match(source, /if \(mountedRef\.current && requestId === loadGeneration\.current\) setLoading\(false\)/);
  assert.match(source, /mountedRef\.current = false;\s*loadGeneration\.current \+= 1;/);
});

test('all risk-rule, builtin-rule and allow/deny mutations share a synchronous single-flight lock', () => {
  assert.match(source, /const mutationInFlight = useRef\(false\)/);
  assert.match(source, /const mutationGeneration = useRef\(0\)/);
  assert.match(source, /const beginMutation = \(\): number \| null =>/);
  assert.match(source, /if \(!mountedRef\.current \|\| mutationInFlight\.current\) return null;/);
  for (const name of ['addRule','removeRule','toggleBuiltinRule','setListEntry']) {
    const start = source.indexOf(`const ${name} = async`);
    const next = source.indexOf('\n  const ', start + 10);
    const handler = source.slice(start, next < 0 ? source.length : next);
    assert.match(handler, /beginMutation\(\)/);
    assert.match(handler, /finishMutation\(requestId\)/);
    assert.match(handler, /isCurrentMutation\(requestId\)/);
  }
});

test('risk mutation owner only releases its own request and unmount invalidates it', () => {
  assert.match(source, /const mutationOwner = useRef<number \| null>\(null\)/);
  assert.match(source, /mutationOwner\.current = requestId/);
  assert.match(source, /if \(mutationOwner\.current !== requestId\) return;/);
  assert.match(source, /mutationOwner\.current = null;\s*mutationInFlight\.current = false;/);
});

test('risk add/remove inputs and retry/refresh respect busy/loading state', () => {
  assert.match(source, /data-testid="risk-retry" disabled=\{busy \|\| loading\}/);
  assert.match(source, /data-testid="risk-refresh" disabled=\{busy \|\| loading\}/);
  assert.match(source, /disabled=\{busy\} onChange=/);
  assert.ok((source.match(/disabled=\{busy\}/g) || []).length >= 10);
  assert.match(source, /disabled=\{busy\}\\s*onChange=/);
});

test('risk list data remains best-effort for individual sections', () => {
  assert.match(source, /Promise\.allSettled\(/);
  assert.match(source, /rulesRes\.status === 'fulfilled'/);
  assert.match(source, /budgetRes\.status === 'fulfilled'/);
});
