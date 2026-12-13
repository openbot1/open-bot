import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/DoctorPanel.tsx', import.meta.url),
  'utf8',
);

test('DoctorPanel announces a failed diagnostic run to assistive technology', () => {
  const error = source.match(/\{error\s*&&\s*<p\b([^>]*)>/);
  assert.ok(error, 'expected the DoctorPanel error paragraph');
  assert.match(error[1], /className="error"/);
  assert.match(error[1], /role="alert"/);
  assert.match(error[1], /aria-atomic="true"/);
});

test('DoctorPanel politely announces the diagnostic verdict', () => {
  const verdict = source.match(/<p\b(?=[^>]*data-testid="doctor-verdict")[^>]*>/);
  assert.ok(verdict, 'expected the DoctorPanel verdict paragraph');
  assert.match(verdict[0], /role="status"/);
  assert.match(verdict[0], /aria-live="polite"/);
  assert.match(verdict[0], /aria-atomic="true"/);
  assert.match(source, /t\('doctor\.verdictOk'/);
  assert.match(source, /t\('doctor\.verdictFail'/);
});
