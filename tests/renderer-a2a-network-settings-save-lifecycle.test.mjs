import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/A2aNetworkSettings.tsx', import.meta.url),
  'utf8',
);

const HELPER = readFileSync(
  new URL('../apps/desktop/src/renderer/components/toolEventRedaction.ts', import.meta.url),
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

test('A2A network policy loads and saves do not publish after unmount', () => {
  assert.match(source, /const mountedRef = useRef\(false\)/);
  assert.match(source, /mountedRef\.current = true;[\s\S]*?return \(\) => \{\s*cancelled = true;\s*mountedRef\.current = false;/);
  assert.match(source, /const res = await window\.openBot\.setA2aNetworkPolicy\([\s\S]*?if \(!mountedRef\.current\) return;\s*setLoopbackNote/);
  assert.match(source, /catch \(e\) \{\s*if \(mountedRef\.current\) \{\s*setError/);
  assert.match(source, /finally \{\s*saveInFlight\.current = false;\s*if \(mountedRef\.current\) setSaving\(false\);/);
});

test('A2A network policy writes are single-flight and settings stay fixed while saving', () => {
  assert.match(source, /const saveInFlight = useRef\(false\)/);
  assert.match(source, /if \(!mountedRef\.current \|\| saveInFlight\.current\) return;\s*saveInFlight\.current = true;/);
  assert.match(source, /checked=\{allowExternal\}\s*disabled=\{saving\}/);
  assert.match(source, /checked=\{acknowledged\}\s*disabled=\{saving\}/);
});

test('A2A network policy feedback is announced accessibly', () => {
  assert.match(source, /className="error" role="alert"/);
  assert.match(source, /className="notice ok" role="status" aria-live="polite" aria-atomic="true"/);
});

test('A2A network load/save exception messages are sanitized before display', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  const expected = "setError(String(redactToolEventValue(e instanceof Error ? e.message : t('a2a.v097.networkLoadError'))));";
  assert.equal(source.split(expected).length - 1, 2);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
  assert.match(source, /if \(mountedRef\.current\) \{\s*setError\(String\(redactToolEventValue/);
  const messages = [
    'A2A network save failed: Bearer INLINE_A2A_NETWORK_TOKEN',
    'policy rejected api_key=INLINE_A2A_NETWORK_KEY',
    'https://user:INLINE_A2A_NETWORK_PASSWORD@a2a.example/policy',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_A2A_NETWORK_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The A2A network policy could not be saved. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
