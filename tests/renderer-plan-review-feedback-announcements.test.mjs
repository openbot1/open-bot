import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/PlanReviewView.tsx'),
  'utf8',
);

test('stored-plan load failures are exposed as atomic alerts', () => {
  assert.match(
    VIEW,
    /\{storedError && <p className="notice" role="alert" aria-atomic="true">\{t\('plan\.loadError'\)\}<\/p>\}/,
  );
  assert.match(
    VIEW,
    /\.catch\(\(\) => \{\s*if \(!cancelled\) setStoredError\(true\);\s*\}\)/,
  );
  assert.match(VIEW, /window\.openBot\['plans:list'\]/);
});

test('plan-review RPC failures are exposed as atomic alerts and remain retryable', () => {
  assert.match(
    VIEW,
    /\{reviewError && \(\s*<p className="notice" style=\{\{ margin: '8px 0 0' \}\} role="alert" aria-atomic="true">\s*\{reviewError\}\s*<\/p>\s*\)\}/,
  );
  assert.match(VIEW, /\.catch\(\(\) => setReviewError\(t\('plan\.reviewError'\)\)\)/);
  assert.match(VIEW, /setReviewError\(null\)/);
  assert.match(VIEW, /onClick=\{\(\) => decide\(\(\) => onApprove\(plan\)/);
  assert.match(VIEW, /onClick=\{\(\) => decide\(\(\) => onReject\(plan\)/);
  assert.match(VIEW, /onClick=\{\(\) => decide\(\(\) => onRequestChanges\(plan, note\.trim\(\)\)/);
});
