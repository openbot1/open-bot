import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/ModelPicker.tsx'),
  'utf8',
);

test('ModelPicker load and action failures are atomic alerts', () => {
  assert.match(
    VIEW,
    /<p className="error" role="alert" aria-atomic="true" data-testid="model-picker-load-error">\{error\}<\/p>/,
  );
  assert.match(
    VIEW,
    /\{error && <p className="error" role="alert" aria-atomic="true" data-testid="model-picker-action-error">\{error\}<\/p>\}/,
  );
});

test('ModelPicker keeps the load retry and provider refresh / re-detect actions', () => {
  assert.match(VIEW, /data-testid="model-picker-retry" onClick=\{\(\) => void loadRail\(\)\}/);
  assert.match(VIEW, /data-testid="model-picker-refresh"[\s\S]*?onClick=\{\(\) => void refreshModels\(\)\}/);
  assert.match(VIEW, /data-testid="model-picker-redetect"[\s\S]*?onClick=\{\(\) => void redetect\(\)\}/);
  assert.match(VIEW, /await window\.openBot\.refreshModels\(\{ providerId: value\.providerId \}\)/);
  assert.match(VIEW, /await window\.openBot\.redetectEngines\(\)/);
});

test('ModelPicker retains the existing provider toggle and selection callbacks', () => {
  assert.match(VIEW, /await onToggleEngine\(kind, !\(entry\.enabled \?\? false\)\)/);
  assert.match(VIEW, /onClick=\{\(\) => void toggleEngine\(entry\)\}/);
  assert.match(VIEW, /onSelect\(\{ providerId: entry\.providerId, model \}\)/);
});
