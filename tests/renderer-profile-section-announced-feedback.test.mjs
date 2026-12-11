import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ProfileSection.tsx', import.meta.url),
  'utf8',
);

test('ProfileSection load and save failures are announced as atomic alerts', () => {
  assert.match(
    source,
    /\{error && <p className="error" role="alert" aria-atomic="true" data-testid="profile-error">\{error\}<\/p>\}/,
  );
  assert.match(source, /setError\(e instanceof Error \? e\.message : t\('profile\.loadError'\)\)/);
  assert.match(source, /setError\(e instanceof Error \? e\.message : t\('profile\.saveError'\)\)/);
});

test('ProfileSection successful profile saves are announced as polite atomic status', () => {
  assert.match(
    source,
    /\{saved && <p className="hint" role="status" aria-live="polite" aria-atomic="true" data-testid="profile-saved">\{t\('profile\.saved'\)\}<\/p>\}/,
  );
});

test('ProfileSection keeps the local profile IPC and save lifecycle unchanged', () => {
  assert.match(source, /\.getUserProfile\(\)/);
  assert.match(source, /window\.openBot\.updateUserProfile\(\{/);
  assert.match(source, /setSaving\(true\)/);
  assert.match(source, /disabled=\{saving\}/);
  assert.match(source, /setSaved\(true\)/);
});
