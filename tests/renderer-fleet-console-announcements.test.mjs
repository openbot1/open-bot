import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetConsoleView.tsx', import.meta.url),
  'utf8',
);

test('Fleet Console load and action failures are announced as atomic alerts', () => {
  assert.match(
    source,
    /\{error && <p\b(?=[^>]*role="alert")(?=[^>]*aria-atomic="true")(?=[^>]*data-testid="fleet-console-load-error")[^>]*>\{error\}<\/p>\}/,
  );
  assert.match(
    source,
    /\{actionError && <p\b(?=[^>]*role="alert")(?=[^>]*aria-atomic="true")(?=[^>]*data-testid="fleet-console-action-error")[^>]*>\{actionError\}<\/p>\}/,
  );
});

test('Fleet Console successful quota feedback is announced politely', () => {
  assert.match(
    source,
    /\{notice && <p\b(?=[^>]*role="status")(?=[^>]*aria-live="polite")(?=[^>]*aria-atomic="true")(?=[^>]*data-testid="fleet-console-notice")[^>]*>\{notice\}<\/p>\}/,
  );
});
