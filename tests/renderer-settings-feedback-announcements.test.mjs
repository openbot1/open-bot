import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/SettingsView.tsx'),
  'utf8',
);

test('initial Settings load failures are announced while the existing retry remains available', () => {
  assert.match(
    VIEW,
    /<p className="error" role="alert" aria-atomic="true" data-testid="settings-load-error">\{error\}<\/p>/,
  );
  assert.match(
    VIEW,
    /<button className="btn secondary" data-testid="settings-retry" onClick=\{\(\) => void loadSettings\(\)\}>/,
  );
});

test('Settings save errors are alerts and confirmed saves are polite atomic status updates', () => {
  assert.match(
    VIEW,
    /\{error && <p className="error" role="alert" aria-atomic="true" data-testid="settings-error">\{error\}<\/p>\}/,
  );
  assert.match(
    VIEW,
    /\{saved && <p className="success" role="status" aria-live="polite" aria-atomic="true" data-testid="settings-saved">\{t\('settings\.saved'\)\}<\/p>\}/,
  );
});

test('announcement markup keeps the existing Settings save and load retry callbacks', () => {
  assert.match(VIEW, /onClick=\{\(\) => void loadSettings\(\)\}/);
  assert.match(VIEW, /const next = await window\.openBot\.setSettings\(\{ providers, locale \}\);/);
  assert.match(VIEW, /setSaved\(true\);/);
});
