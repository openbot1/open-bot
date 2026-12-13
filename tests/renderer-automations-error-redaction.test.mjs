import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AutomationsView.tsx', import.meta.url),
  'utf8',
);

test('Automation IPC and credential-operation errors are redacted before entering the error banner', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal((source.match(/setError\\(String\\(redactToolEventValue\\(e instanceof Error \\? e\\.message : t\\('automations\\.[^']+'\\)\\)\\)\\);/g) || []).length, 22);
  assert.doesNotMatch(source, /setError\\(e instanceof Error \\? e\\.message : t\\('automations\\.[^']+'\\)\\);/);
  assert.match(source, /if \\(isCurrentCredentialAction\\(requestId\\)\\) \\{\\s*setError\\(String\\(redactToolEventValue\\(/);
});
