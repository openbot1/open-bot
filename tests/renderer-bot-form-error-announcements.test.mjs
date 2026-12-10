import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/BotForm.tsx'),
  'utf8',
);

test('BotForm validation and save errors are atomic alerts', () => {
  assert.match(
    VIEW,
    /\{error && <p className="error" role="alert" aria-atomic="true" data-testid="bot-form-error">\{error\}<\/p>\}/,
  );
});

test('BotForm retains required-name validation and save error handling', () => {
  assert.match(VIEW, /if \(!name\.trim\(\)\) \{\s*setError\(t\('botForm\.nameRequired'\)\);\s*return;\s*\}/);
  assert.match(VIEW, /catch \(e\) \{\s*setError\(e instanceof Error \? e\.message : t\('botForm\.saveError'\)\);\s*\}/);
  assert.match(VIEW, /finally \{\s*setSaving\(false\);\s*\}/);
  assert.match(VIEW, /onClick=\{submit\} disabled=\{saving\}/);
});

test('BotForm continues to submit the existing bot fields through onSave', () => {
  for (const field of [
    'name: name.trim()',
    'description: description.trim() || undefined',
    'providerId,',
    'model: model.trim()',
    'disabledProviders,',
    'systemPrompt,',
    'workspaceDir: workspaceDir.trim()',
    'approvalLevel,',
    'confirmationPolicy,',
    'color,',
  ]) {
    assert.ok(VIEW.includes(field), `existing save payload must retain ${field}`);
  }
  assert.match(VIEW, /await onSave\(\{/);
});
