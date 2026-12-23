import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENTS = {
  v3: readFileSync(path.join(ROOT, 'apps/desktop/src/renderer/components/MemoryV3View.tsx'), 'utf8'),
  v5: readFileSync(path.join(ROOT, 'apps/desktop/src/renderer/components/MemoryV5View.tsx'), 'utf8'),
  letta: readFileSync(path.join(ROOT, 'apps/desktop/src/renderer/components/MemoryLettaView.tsx'), 'utf8'),
};
const HELPER = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/toolEventRedaction.ts'),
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

test('Memory V3 load/resolve/restore errors use display-only credential redaction', () => {
  const source = COMPONENTS.v3;
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  for (const [fallback, count] of [
    ['memory.v3.loadError', 3],
    ['memory.v3.resolveError', 1],
    ['memory.v3.restoreError', 1],
  ]) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(source.split(expected).length - 1, count, `${fallback} paths are redacted`);
  }
  assert.equal((source.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 5);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
});

test('Memory V5 load and consolidation errors use display-only credential redaction', () => {
  const source = COMPONENTS.v5;
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  for (const [fallback, count] of [['memory.v5.loadError', 2], ['memory.v5.consolidateError', 1]]) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(source.split(expected).length - 1, count, `${fallback} paths are redacted`);
  }
  assert.equal((source.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 3);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
});

test('Memory Letta load and save errors use display-only credential redaction', () => {
  const source = COMPONENTS.letta;
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  for (const [fallback, count] of [['memoryLetta.loadError', 3], ['memoryLetta.saveError', 6]]) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(source.split(expected).length - 1, count, `${fallback} paths are redacted`);
  }
  assert.equal((source.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 9);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
});

test('legacy Memory error redaction hides credential-bearing values but preserves ordinary diagnostics', () => {
  const messages = [
    'Memory request failed: Bearer INLINE_LEGACY_MEMORY_TOKEN',
    'Memory save rejected api_key=INLINE_LEGACY_MEMORY_KEY',
    'https://user:INLINE_LEGACY_MEMORY_PASSWORD@memory.example/settings',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_LEGACY_MEMORY_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The memory operation could not be completed. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
