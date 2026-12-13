import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetConsoleView.tsx', import.meta.url),
  'utf8',
);

const HELPER_SOURCE = readFileSync(
  new URL('../apps/desktop/src/renderer/components/toolEventRedaction.ts', import.meta.url),
  'utf8',
);
const compiledHelper = ts.transpileModule(HELPER_SOURCE, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiledHelper).toString('base64')}`;
const { redactToolEventValue, REDACTED_TOOL_EVENT_VALUE } = await import(helperUrl);

test('Fleet Console serializes role mutations through the shared busy guard', () => {
  const start = source.indexOf('async function handleSetRole');
  const end = source.indexOf('\n  async function handleRemoveUser', start);
  assert.ok(start >= 0 && end > start, 'expected the role-update handler');
  const handler = source.slice(start, end);
  assert.match(handler, /setBusy\(true\)/);
  assert.match(handler, /await callOpenBot<FleetConsoleUserView>\('fleet:console-set-role'/);
  assert.match(handler, /finally \{\s*setBusy\(false\);\s*\}/);
});

test('Fleet Console role selectors are disabled while a role mutation is in flight', () => {
  assert.match(
    source,
    /<select\s+value=\{user\.role\}\s+disabled=\{busy\}\s+onChange=\{\(e\) => void handleSetRole/,
  );
});

test('renderer error feedback is sanitized before display', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  const expected = `setError(String(redactToolEventValue((err as Error).message || t('${item.fallback}'))));`;
  assert.equal(source.split(expected).length - 1, 1);
  assert.doesNotMatch(source, /setError\(\(err as Error\)\.message/);
  const messages = [
    'Operation failed: Bearer INLINE_FLEET_TOKEN',
    'action rejected api_key=INLINE_FLEET_KEY',
    'https://user:INLINE_FLEET_PASSWORD@fleet.example/action',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_FLEET_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The requested fleet action could not be completed. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
