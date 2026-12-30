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


test('generic Settings IPC errors keep their existing redaction boundary', () => {
  assert.ok(source.includes("import { redactDisplayValue } from './settingsChildErrorRedaction';"));
  assert.ok(source.includes('redactDisplayValue(hookCommandsError) as string'));
  assert.ok(source.includes('redactDisplayValue(formError) as string'));
  assert.ok(source.includes('redactDisplayValue(testGateError) as string'));
  assert.ok(source.includes('redactDisplayValue(hookLogError) as string'));
  assert.ok(source.includes('(hookLog ?? []).map((entry) => redactDisplayValue(entry) as HookLogView)'));
});
