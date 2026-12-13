import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/CrashReportsSection.tsx', import.meta.url),
  'utf8',
);

test('Crash report load, toggle, read and delete errors are redacted before display', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal(source.split("setError(String(redactToolEventValue(e instanceof Error ? e.message : t('settings.crashReportsLoadError'))))").length - 1, 1);
  assert.equal(source.split("setError(String(redactToolEventValue(e instanceof Error ? e.message : t('settings.crashReportsToggleError'))))").length - 1, 1);
  assert.equal(source.split("setError(String(redactToolEventValue(e instanceof Error ? e.message : t('settings.crashReportsReadError'))))").length - 1, 1);
  assert.equal(source.split("setError(String(redactToolEventValue(e instanceof Error ? e.message : t('settings.crashReportsDeleteError'))))").length - 1, 2);
  assert.ok(!source.includes('setError(e instanceof Error ? e.message'));
  assert.ok(source.includes('role="alert"'));
});
