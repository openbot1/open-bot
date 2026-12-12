import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/A2aNetworkSettings.tsx', import.meta.url),
  'utf8',
);

test('A2A network policy loads and saves do not publish after unmount', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(source, /mountedRef\.current = true;[\s\S]*?return \(\) => \{\s*cancelled = true;\s*mountedRef\.current = false;/);
  assert.match(source, /const res = await window\.openBot\.setA2aNetworkPolicy\([\s\S]*?if \(!mountedRef\.current\) return;\s*setLoopbackNote/);
  assert.match(source, /catch \(e\) \{\s*if \(mountedRef\.current\) \{\s*setError/);
  assert.match(source, /finally \{\s*saveInFlight\.current = false;\s*if \(mountedRef\.current\) setSaving\(false\);/);
});

test('A2A network policy writes are single-flight and settings stay fixed while saving', () => {
  assert.match(source, /const saveInFlight = useRef\(false\)/);
  assert.match(source, /if \(!mountedRef\.current \|\| saveInFlight\.current\) return;\s*saveInFlight\.current = true;/);
  assert.match(source, /checked=\{allowExternal\}\s*disabled=\{saving\}/);
  assert.match(source, /checked=\{acknowledged\}\s*disabled=\{saving\}/);
});

test('A2A network policy feedback is announced accessibly', () => {
  assert.match(source, /className="error" role="alert"/);
  assert.match(source, /className="notice ok" role="status" aria-live="polite" aria-atomic="true"/);
});
