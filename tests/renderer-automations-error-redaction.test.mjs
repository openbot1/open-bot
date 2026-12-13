import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AutomationsView.tsx', import.meta.url),
  'utf8',
);

test('Automation IPC and credential-operation errors are redacted before entering the error banner', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal(source.split('setError(String(redactToolEventValue(e instanceof Error ? e.message : t(\'automations.').length - 1, 22);
  assert.ok(!source.includes('setError(e instanceof Error ? e.message : t(\'automations.'));
  assert.ok(source.includes('if (isCurrentCredentialAction(requestId)) {\n            setError(String(redactToolEventValue('));
});
