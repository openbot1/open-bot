import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MEMORY = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/MemoryBlocksEditor.tsx'),
  'utf8',
);
const VOICE = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/VoiceSessionPanel.tsx'),
  'utf8',
);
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

test('MemoryBlocksEditor load/history/create/save/delete/restore errors are redacted before display', () => {
  assert.ok(MEMORY.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  const fallbacks = [
    'memoryBlockEditor.loadError',
    'memoryBlockEditor.historyError',
    'memoryBlockEditor.createError',
    'memoryBlockEditor.saveError',
    'memoryBlockEditor.deleteError',
    'memoryBlockEditor.restoreError',
  ];
  for (const fallback of fallbacks) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(MEMORY.split(expected).length - 1, 1, `${fallback} uses display-only redaction`);
  }
  assert.equal((MEMORY.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 6);
  assert.doesNotMatch(MEMORY, /setError\(e instanceof Error \? e\.message/);
});

test('VoiceSessionPanel load/create/connect/stop/delete/simulate/barge-in/VAD errors are redacted', () => {
  assert.ok(VOICE.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  const fallbacks = [
    'voice.v7.loadError',
    'voice.v7.createError',
    'voice.v7.connectError',
    'voice.v7.stopError',
    'voice.v7.deleteError',
    'voice.v7.simulateError',
    'voice.v7.bargeInError',
    'voice.v7.vadError',
  ];
  for (const fallback of fallbacks) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(VOICE.split(expected).length - 1, 1, `${fallback} uses display-only redaction`);
  }
  assert.equal((VOICE.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 8);
  assert.doesNotMatch(VOICE, /setError\(e instanceof Error \? e\.message/);
});

test('Memory and Voice renderer error redaction hides credentials but preserves ordinary diagnostics', () => {
  const messages = [
    'Memory block restore failed: Bearer INLINE_EDITOR_TOKEN',
    'Voice session create rejected api_key=INLINE_VOICE_KEY',
    'https://user:INLINE_VOICE_PASSWORD@voice.example/session',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_EDITOR_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The voice session could not be connected. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
