import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/DoctorPanel.tsx', import.meta.url),
  'utf8',
);

test('DoctorPanel keeps one persistent polite status region for run and result transitions', () => {
  assert.match(source, /data-testid="doctor-live-status"[\s\S]*?role="status"[\s\S]*?aria-live="polite"[\s\S]*?aria-atomic="true"/);
  assert.match(source, /const liveStatus = running[\s\S]*?report\.summary\.fail/);
  assert.match(source, /\{liveStatus\}/);
  assert.match(source, /data-testid="doctor-verdict"[\s\S]*?aria-hidden="true"/);
});

test('DoctorPanel exposes failures as a single atomic alert and handles a missing IPC method', () => {
  assert.match(source, /typeof window\.openBot\.runDoctor !== 'function'[\s\S]*?setError\(t\('doctor\.error'\)\)/);
  assert.match(source, /data-testid="doctor-error"[^>]*role="alert" aria-atomic="true"/);
  assert.doesNotMatch(source, /<p className="error">\{error\}<\/p>/);
});

test('DoctorPanel ignores results after unmount and guards state commits by request identity', () => {
  assert.match(source, /const requestRef = useRef\(0\)/);
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(source, /mountedRef\.current = false;\s*requestRef\.current \+= 1;/);
  assert.match(source, /const isCurrent = \(\) => mountedRef\.current && requestRef\.current === requestId/);
  assert.match(source, /if \(!isCurrent\(\)\) return;/);
  assert.match(source, /if \(isCurrent\(\)\) setRunning\(false\)/);
});
