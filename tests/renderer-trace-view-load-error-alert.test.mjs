import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENT = path.join(
  REPO,
  'apps',
  'desktop',
  'src',
  'renderer',
  'components',
  'TraceView.tsx',
);
const HELPER = path.join(
  REPO,
  'apps',
  'desktop',
  'src',
  'renderer',
  'components',
  'toolEventRedaction.ts',
);

const helperSource = fs.readFileSync(HELPER, 'utf8');
const compiledHelper = ts.transpileModule(helperSource, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiledHelper).toString('base64')}`;
const { redactToolEventValue, REDACTED_TOOL_EVENT_VALUE } = await import(helperUrl);

test('TraceView announces list and detail load errors assertively', () => {
  const source = fs.readFileSync(COMPONENT, 'utf8');
  assert.match(
    source,
    /\{error && <p className="error" role="alert" data-testid="trace-load-error">\{error\}<\/p>\}/,
    'the shared load error is an alert',
  );
  assert.match(source, /setError\(t\('trace\.unavailable'\)\)/, 'missing list IPC is reported');
  assert.match(source, /setError\(t\('trace\.notFound'\)\)/, 'missing trace detail is reported');
  assert.equal(
    (source.match(/setError\(String\(redactToolEventValue\(e instanceof Error \? e\.message : t\('trace\.loadError'\)\)\)\);/g) ?? []).length,
    2,
    'both asynchronous load paths sanitize error messages before storing display state',
  );
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
  assert.match(source, /onClick=\{\(\) => void loadList\(\)\}/, 'manual list refresh remains available');
  assert.match(source, /onClick=\{\(\) => void openTrace\(selected\.traceId\)\}/, 'detail refresh remains available');
});

test('TraceView error sanitization hides credential material without suppressing ordinary diagnostics', () => {
  const messages = [
    'OAuth failed: Bearer INLINE_TRACE_TOKEN',
    'Provider returned api_key=INLINE_TRACE_KEY',
    'https://user:INLINE_TRACE_PASSWORD@trace.example/callback',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_TRACE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The trace could not be loaded. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
