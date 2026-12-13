import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AcpControlCenterView.tsx', import.meta.url),
  'utf8',
);

test('ACP Control Center load, discovery, action and probe errors are redacted before display', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal(source.split("setError(String(redactToolEventValue((err as Error).message || t('acpControl.loadError'))))").length - 1, 2);
  assert.equal(source.split("setError(String(redactToolEventValue((err as Error).message || t('acpControl.actionError'))))").length - 1, 2);
  assert.ok(source.includes('{found.error && <span> — {String(redactToolEventValue(found.error))}</span>}'));
  assert.ok(!source.includes("setError((err as Error).message || t('acpControl.loadError'))"));
  assert.ok(!source.includes("setError((err as Error).message || t('acpControl.actionError'))"));
  assert.ok(!source.includes('{found.error && <span> — {found.error}</span>}'));
  assert.ok(source.includes('if (mountedRef.current) setError(String(redactToolEventValue('));
});
