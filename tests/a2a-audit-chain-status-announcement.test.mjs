import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/A2aAuditV29Panel.tsx', import.meta.url),
  'utf8',
);

test('A2A audit integrity announces a broken hash chain as an assertive alert', () => {
  assert.match(source, /role=\{view\.chainOk \? 'status' : 'alert'\}/);
  assert.match(source, /aria-atomic="true"/);
  assert.match(source, /data-testid="a2a-audit-chain-status"/);
});

test('A2A audit integrity keeps the localized healthy/broken copy and broken sequence', () => {
  assert.match(source, /view\.chainOk \? t\('fleet\.v29\.chainIntact'\) :/);
  assert.match(source, /t\('fleet\.v29\.chainBroken'\)/);
  assert.match(source, /view\.brokenSeq \?\? '\?'/);
});
