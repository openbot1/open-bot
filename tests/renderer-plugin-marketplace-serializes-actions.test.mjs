import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/PluginMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Plugin Marketplace serializes all install/enable mutations through one synchronous guard', () => {
  assert.match(source, /const actionInFlight = useRef\(false\)/);
  assert.match(source, /if \(!mountedRef\.current \|\| actionInFlight\.current\) return;/);
  assert.match(source, /actionInFlight\.current = true;/);
  assert.match(source, /actionInFlight\.current = false;/);
});

test('Plugin Marketplace toggle/install handlers only publish results while mounted', () => {
  assert.match(source, /await callOpenBot<\{ id: string; enabled: boolean \}>\([\s\S]*?\);\s*if \(!mountedRef\.current\) return;/);
  assert.match(source, /await callOpenBot<unknown>\('plugin-templates:apply',[\s\S]*?\);\s*if \(!mountedRef\.current\) return;/);
  assert.match(source, /catch \(err\) \{\s*if \(!mountedRef\.current\) return;\s*setActionError/);
});

test('Plugin Marketplace disables every row action while the shared busy slot is occupied', () => {
  assert.match(source, /disabled=\{busyId !== null\}/);
  assert.match(source, /disabled=\{busyId !== null \|\| !entry\.hasEntry\}/);
});

test('Plugin Marketplace action cleanup only releases visible busy state while mounted', () => {
  assert.match(source, /actionInFlight\.current = false;\s*if \(mountedRef\.current\) setBusyId\(null\)/);
});
