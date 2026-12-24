import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENT = fs.readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/TraceView.tsx'),
  'utf8',
);
const REDACTION_SOURCE = fs.readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/traceErrorRedaction.ts'),
  'utf8',
);
const compiled = ts.transpileModule(REDACTION_SOURCE, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const redactionUrl = `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`;
const { redactTraceError, REDACTED_TRACE_ERROR } = await import(redactionUrl);

test('TraceView announces errors and redacts both list and detail failures', () => {
  assert.match(
    COMPONENT,
    /\{error && <p className="error trace-view__error" role="alert" data-testid="trace-load-error">\{error\}<\/p>\}/,
  );
  const localizedLoadCall = "setError(String(redactTraceError(e instanceof Error ? e.message : t('trace.loadError'), t('trace.redactedError'))));";
  const redactedCalls = COMPONENT.split(localizedLoadCall).length - 1;
  assert.equal(redactedCalls.length, 2, 'list and detail failures use display-only credential redaction');
  assert.ok(COMPONENT.includes("import { redactTraceError } from './traceErrorRedaction';"));
  assert.ok(COMPONENT.includes("setError(t('trace.unavailable'))"));
  assert.ok(COMPONENT.includes("setError(t('trace.notFound'))"));
});

test('TraceView drops stale list/detail responses and invalidates requests on bot changes, unmount and back', () => {
  assert.match(COMPONENT, /const listRequestId = useRef\(0\)/);
  assert.match(COMPONENT, /listRequestId\.current === requestId/);
  assert.match(COMPONENT, /if \(isCurrent\(\)\) setLoading\(false\)/);
  assert.match(COMPONENT, /const detailRequestId = useRef\(0\)/);
  assert.match(COMPONENT, /detailRequestId\.current === requestId/);
  assert.match(COMPONENT, /if \(isCurrent\(\)\) setDetailLoading\(false\)/);
  assert.match(COMPONENT, /mountedRef\.current = false;[\s\S]*?listRequestId\.current \+= 1;[\s\S]*?detailRequestId\.current \+= 1;/);
  assert.match(COMPONENT, /useLayoutEffect\([\s\S]*?listRequestId\.current \+= 1;[\s\S]*?detailRequestId\.current \+= 1;[\s\S]*?setSelected\(null\);[\s\S]*?setTraces\(\[\]\);[\s\S]*?setLoading\(true\);[\s\S]*?setError\(''\);[\s\S]*?\}, \[botId\]\);/);
  assert.match(COMPONENT, /detailRequestId\.current \+= 1;[\s\S]*?setDetailLoading\(false\);[\s\S]*?setSelected\(null\);/);
});

test('TraceView display-redacts persisted span text and attributes in addition to IPC load errors', () => {
  for (const call of [
    "redactTraceError(span.inputSummary, t('trace.redactedError'))",
    "redactTraceError(span.outputSummary, t('trace.redactedError'))",
    "redactTraceError(span.error, t('trace.redactedError'))",
    "redactTraceError(String(value), t('trace.redactedError'))",
  ]) {
    assert.ok(COMPONENT.includes(call), 'persisted span field uses localized display redaction: ' + call);
  }
  assert.ok(COMPONENT.includes('const attributesText = span.attributes'));
  assert.ok(COMPONENT.includes('{attributesText && ('));
});

test('TraceView display redaction hides credentials but preserves ordinary diagnostics', () => {
  const messages = [
    'OAuth failed: Bearer INLINE_TRACE_TOKEN',
    'Provider returned api_key=INLINE_TRACE_KEY',
    'https://user:INLINE_TRACE_PASSWORD@trace.example/callback',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_TRACE_KEY\\n-----END PRIVATE KEY-----',
    'signed request eyJabcdefghijk.abcdefghijk.abcdefghijk',
  ];
  for (const message of messages) {
    assert.equal(redactTraceError(message), REDACTED_TRACE_ERROR, message);
  }
  const ordinary = 'The trace could not be loaded. Please try again.';
  assert.equal(redactTraceError(ordinary), ordinary);
});
