import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/CanvasView.tsx'),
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

test('Canvas load/read/delete errors are sanitized before accessible alert display', () => {
  assert.ok(VIEW.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  for (const fallback of ['canvas.loadError', 'canvas.readError', 'canvas.deleteError']) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(VIEW.split(expected).length - 1, 1, `${fallback} uses display-only redaction`);
  }
  assert.equal((VIEW.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 3);
  assert.doesNotMatch(VIEW, /setError\(e instanceof Error \? e\.message/);
  assert.match(VIEW, /className="error" role="alert"/);
});

test('Canvas redaction preserves ordinary feedback and hides credential-bearing errors', () => {
  const messages = [
    'Canvas load failed: Bearer INLINE_CANVAS_TOKEN',
    'Canvas read failed api_key=INLINE_CANVAS_KEY',
    'https://user:INLINE_CANVAS_PASSWORD@canvas.example/read',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_CANVAS_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The canvas could not be loaded. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});

test('Canvas bot selection, list/detail generations and delete ownership remain present', () => {
  assert.ok(VIEW.includes('const listRequestId = useRef(0)'));
  assert.ok(VIEW.includes('const viewRequestId = useRef(0)'));
  assert.ok(VIEW.includes('const effectiveBotIdRef = useRef<string | null>(null)'));
  assert.ok(VIEW.includes('effectiveBotIdRef.current = effectiveBotId'));
  assert.ok(VIEW.includes('if (!mountedRef.current || effectiveBotIdRef.current !== requestedBotId) return;'));
});
