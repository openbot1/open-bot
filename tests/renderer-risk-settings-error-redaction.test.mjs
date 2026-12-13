import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/RiskSettingsSection.tsx', import.meta.url),
  'utf8',
);

test('Risk Settings mutation errors pass through display-only redaction', () => {
  assert.match(
    source,
    /import \{ redactToolEventValue \} from '\.\/toolEventRedaction';/,
  );
  assert.match(
    source,
    /function errorMessage\(err: unknown\): string \{\s+const message = err instanceof Error \? err\.message : String\(err\);\s+const safeMessage = redactToolEventValue\(message\);\s+return typeof safeMessage === 'string' \? safeMessage : String\(safeMessage\);\s+\}/,
  );
  assert.equal((source.match(/setError\(errorMessage\(err\)\)/g) || []).length, 4);
  assert.doesNotMatch(source, /return err instanceof Error \? err\.message : String\(err\);/);
});

test('redaction stays at the Risk Settings display boundary', () => {
  assert.match(source, /window\.openBot\.addRiskRule\(rule\)/);
  assert.match(source, /window\.openBot\.removeRiskRule\(id\)/);
  assert.match(source, /window\.openBot\.setBuiltinRiskRuleEnabled\(id, enabled\)/);
  assert.match(source, /window\.openBot\.setRiskListEntry\(list, action, trimmed\)/);
  assert.match(source, /role="alert" aria-atomic="true" data-testid="risk-settings-error"/);
  assert.match(source, /role="status" aria-live="polite" aria-atomic="true" data-testid="risk-settings-notice"/);
});
