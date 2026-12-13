import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const componentSource = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AppErrorBanner.tsx', import.meta.url),
  'utf8',
);
const helperSource = readFileSync(
  new URL('../apps/desktop/src/renderer/components/toolEventRedaction.ts', import.meta.url),
  'utf8',
);

const compiledHelper = ts.transpileModule(helperSource, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiledHelper).toString('base64')}`;
const { redactToolEventValue, REDACTED_TOOL_EVENT_VALUE } = await import(helperUrl);

test('global app error banner redacts credential-bearing messages before display', () => {
  assert.ok(componentSource.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.match(componentSource, /const displayMessage = String\(redactToolEventValue\(message\)\);/);
  assert.ok(componentSource.includes('<strong>{displayMessage}</strong>'));
  assert.ok(!componentSource.includes('<strong>{message}</strong>'));
  assert.ok(componentSource.includes('role="alert"'));
});

test('credential-like app errors are hidden while ordinary diagnostics remain readable', () => {
  const messages = [
    'OAuth failed: Bearer INLINE_APP_TOKEN',
    'Provider returned api_key=INLINE_APP_KEY',
    'https://user:INLINE_APP_PASSWORD@api.example.com/callback',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_APP_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }

  const ordinary = 'The application could not load your bots. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
