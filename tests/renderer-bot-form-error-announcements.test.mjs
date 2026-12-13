import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/BotForm.tsx'),
  'utf8',
);

const HELPER = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/toolEventRedaction.ts'),
  'utf8',
);
const compiledHelper = ts.transpileModule(HELPER, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiledHelper).toString('base64')}`;
const { redactToolEventValue, REDACTED_TOOL_EVENT_VALUE } = await import(helperUrl);

test('BotForm validation and save errors are atomic alerts', () => {
  assert.match(
    VIEW,
    /\{error && <p className="error" role="alert" aria-atomic="true" data-testid="bot-form-error">\{error\}<\/p>\}/,
  );
});

test('BotForm retains required-name validation and save error handling', () => {
  assert.match(VIEW, /if \(!name\.trim\(\)\) \{\s*setError\(t\('botForm\.nameRequired'\)\);\s*return;\s*\}/);
  assert.match(VIEW, /catch \(e\) \{\s*setError\(String\(redactToolEventValue\(e instanceof Error \? e\.message : t\('botForm\.saveError'\)\)\)\);\s*\}/);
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

test('BotForm save errors are redacted before display while validation text remains local', () => {
  assert.ok(VIEW.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal(
    (VIEW.match(/setError\(String\(redactToolEventValue\(e instanceof Error \? e\.message : t\('botForm\.saveError'\)\)\)\);/g) ?? []).length,
    1,
    'save exception message passes through display-only redaction',
  );
  assert.doesNotMatch(VIEW, /setError\(e instanceof Error \? e\.message/);
  const messages = [
    'Save failed: Bearer INLINE_BOT_TOKEN',
    'provider rejected api_key=INLINE_BOT_KEY',
    'https://user:INLINE_BOT_PASSWORD@provider.example/settings',
    'AWS key AKIAABCDEFGHIJKLMNOP',
    '-----BEGIN PRIVATE KEY-----\\nINLINE_BOT_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The bot could not be saved. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
