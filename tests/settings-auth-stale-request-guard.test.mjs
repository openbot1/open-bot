import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/SettingsView.tsx', import.meta.url),
  'utf8',
);

const loadAuthStart = source.indexOf('const loadAuth = async () => {');
const loadAuthEnd = source.indexOf('\n  const saveProfileName', loadAuthStart);
const loadAuth = source.slice(loadAuthStart, loadAuthEnd);

test('Settings auth reloads are sequenced and only the newest request may commit state', () => {
  assert.ok(loadAuthStart >= 0 && loadAuthEnd > loadAuthStart);
  assert.match(loadAuth, /const requestId = \+\+authRequestRef\.current/);
  assert.match(loadAuth, /const isCurrent = \(\) => authMountedRef\.current && authRequestRef\.current === requestId/);
  assert.equal((loadAuth.match(/if \(!isCurrent\(\)\) return;/g) ?? []).length, 6);
  assert.match(loadAuth, /if \(isCurrent\(\) && showLoading\) setAuthLoading\(false\)/);
});

test('Settings auth reload invalidates in-flight results when the view unmounts', () => {
  assert.match(source, /const authRequestRef = useRef\(0\)/);
  assert.match(source, /const authMountedRef = useRef\(true\)/);
  assert.match(source, /authMountedRef\.current = false;\s*authRequestRef\.current \+= 1;/);
});
