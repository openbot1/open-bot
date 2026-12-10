import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/SettingsGeneralTab.tsx'),
  'utf8',
);

test('Settings General load and update-policy failures are announced as atomic alerts', () => {
  for (const id of [
    'usage-error',
    'update-required-error',
    'update-status-error',
    'update-check-error',
    'limits-error',
  ]) {
    assert.match(
      VIEW,
      new RegExp(`<p className="error" role="alert" aria-atomic="true" data-testid="${id}">`),
      `${id} must be exposed as an atomic alert`,
    );
  }
});

test('error announcements preserve the existing retry and update-check actions', () => {
  assert.match(VIEW, /data-testid="usage-retry" onClick=\{\(\) => void reloadUsage\(\)\}/);
  assert.match(VIEW, /data-testid="update-status-retry" onClick=\{\(\) => void reloadUpdateStatus\(\)\}/);
  assert.match(VIEW, /data-testid="limits-retry" onClick=\{\(\) => void reloadLimits\(\)\}/);
  assert.match(VIEW, /onClick=\{\(\) => void checkUpdate\(\)\}/);
});

test('Settings General retains its existing spend-limit save callback', () => {
  assert.match(VIEW, /onClick=\{\(\) => void saveLimits\(\)\}/);
});
