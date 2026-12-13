import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/HookCommandSection.tsx', import.meta.url),
  'utf8',
);

test('hook test-run stdout, stderr, errors and decision reasons are redacted before display', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes('String(redactToolEventValue(testRun.result.stdout.trim()))'));
  assert.ok(source.includes('String(redactToolEventValue(testRun.result.stderr.trim()))'));
  assert.ok(source.includes('String(redactToolEventValue(testRun.result.error ?? t(\'settings.hooksCommandSaveError\')))'));
  assert.ok(source.includes('String(redactToolEventValue(testRun.result.decision.reason))'));
  assert.ok(!source.includes('<pre>{testRun.result.stdout.trim()}</pre>'));
  assert.ok(!source.includes('<pre>{testRun.result.stderr.trim()}</pre>'));
});

test('recent hook log reason and error are redacted before display', () => {
  assert.ok(source.includes('String(redactToolEventValue(r.reason))'));
  assert.ok(source.includes('String(redactToolEventValue(r.error))'));
});
