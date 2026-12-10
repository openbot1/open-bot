import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/PlanReviewView.tsx'),
  'utf8',
);

test('PlanReviewView synchronously guards duplicate review RPC submissions', () => {
  assert.match(VIEW, /const \[decisionPending, setDecisionPending\] = useState\(false\);/);
  assert.match(VIEW, /const decisionPendingRef = useRef\(false\);/);
  assert.match(
    VIEW,
    /if \(decisionPendingRef\.current \|\| decided !== null\) return;\s*decisionPendingRef\.current = true;\s*setDecisionPending\(true\);/,
    'a ref guard prevents repeated clicks before React has re-rendered',
  );
  assert.match(
    VIEW,
    /\.finally\(\(\) => \{\s*decisionPendingRef\.current = false;\s*setDecisionPending\(false\);\s*\}\);/,
    'the guard is released on both success and failure so a failed decision can be retried',
  );
  assert.match(
    VIEW,
    /void Promise\.resolve\(\)\s*\.then\(fn\)\s*\.then\(\(\) => setDecided/,
    'synchronously thrown callbacks are converted to rejections and still release the guard',
  );
});

test('PlanReviewView disables all decision controls while the RPC is pending', () => {
  assert.match(VIEW, /value=\{note\}\s+onChange=\{\(e\) => setNote\(e\.target\.value\)\}\s+disabled=\{decisionPending\}/);
  assert.match(VIEW, /className="btn ok"\s+disabled=\{decisionPending\}/);
  assert.match(VIEW, /className="btn danger"\s+disabled=\{decisionPending\}/);
  assert.match(VIEW, /className="btn secondary"\s+disabled=\{decisionPending \|\| note\.trim\(\)\.length === 0\}/);
});

test('successful plan decisions are announced in a polite atomic status region', () => {
  assert.match(
    VIEW,
    /<p className="notice summary" style=\{\{ margin: '12px 0 0' \}\} role="status" aria-live="polite" aria-atomic="true">\s*\{decided\}\s*<\/p>/,
  );
  assert.match(VIEW, /role="alert" aria-atomic="true"/, 'the parent PR 220 error announcement remains present');
});
