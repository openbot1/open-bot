import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/SettingsSecurityTab.tsx'),
  'utf8',
);

test('Settings Security load failures are exposed as atomic alerts', () => {
  for (const [id, expression] of [
    ['auth-error', 'authError'],
    ['vault-error', 'vaultError'],
    ['nostorage-error', 'noStorageError'],
    ['onepassword-error', 'onePasswordError'],
  ]) {
    assert.match(
      VIEW,
      new RegExp(`<p className="error" role="alert" aria-atomic="true" data-testid="${id}">\\{${expression}\\}</p>`),
      `${id} must be exposed as an atomic alert`,
    );
  }
});

test('Security alerts preserve retry, status-check, and toggle actions', () => {
  assert.match(VIEW, /data-testid="auth-retry" onClick=\{\(\) => void reloadAuth\(\)\}/);
  assert.match(VIEW, /data-testid="vault-retry" onClick=\{\(\) => void reloadVault\(\)\}/);
  assert.match(VIEW, /data-testid="nostorage-retry" onClick=\{\(\) => void reloadNoStorage\(\)\}/);
  assert.match(VIEW, /data-testid="onepassword-check"[\s\S]*?onClick=\{\(\) => void checkOnePassword\(\)\}/);
  assert.match(VIEW, /onChange=\{\(e\) => void toggleOnePassword\(e\.target\.checked\)\}/);
});
