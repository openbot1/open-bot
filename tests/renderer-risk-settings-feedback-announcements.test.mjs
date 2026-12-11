import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/RiskSettingsSection.tsx', import.meta.url),
  'utf8',
);

test('risk settings load/action errors are exposed as an atomic alert', () => {
  assert.match(
    source,
    /<p className="error" role="alert" aria-atomic="true" data-testid="risk-settings-error">\{error\}<\/p>/,
  );
});

test('risk settings success notices are exposed as a polite atomic status', () => {
  assert.match(
    source,
    /\{notice && <p className="hint" role="status" aria-live="polite" aria-atomic="true" data-testid="risk-settings-notice">\{notice\}<\/p>\}/,
  );
});

test('feedback semantics wrap the existing error and notice state without changing IPC paths', () => {
  assert.match(source, /setError\(t\('settings\.risk\.loadError'\)\)/);
  assert.match(source, /setNotice\(t\('settings\.risk\.ruleAdded'\)\)/);
  assert.match(source, /window\.openBot\.addRiskRule\(rule\)/);
  assert.match(source, /window\.openBot\.removeRiskRule\(id\)/);
  assert.match(source, /window\.openBot\.setBuiltinRiskRuleEnabled\(id, enabled\)/);
  assert.match(source, /window\.openBot\.setRiskListEntry\(list, action, trimmed\)/);
});
