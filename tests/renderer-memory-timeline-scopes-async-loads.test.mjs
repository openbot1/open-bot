import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryTimelineView.tsx', import.meta.url),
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

test('Memory Timeline ignores stale multi-IPC loads after bot selection changes', () => {
  assert.match(source, /const activeBotIdRef = useRef\(activeBot\?\.id \?\? null\)/);
  assert.match(source, /const loadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadGeneration\.current/);
  assert.match(source, /requestId !== loadGeneration\.current \|\| id !== activeBotIdRef\.current/);
  assert.match(source, /requestId === loadGeneration\.current && id === activeBotIdRef\.current/);
});

test('Memory Timeline invalidates old loads and restores when the active bot changes or the view unmounts', () => {
  assert.match(
    source,
    /return \(\) => \{\s*loadGeneration\.current \+= 1;\s*restoreGeneration\.current \+= 1;\s*\};[\s\S]*\}, \[activeBot\?\.id\]\);/,
  );
});

test('Memory Timeline prevents a restore for a previous bot from publishing notice or error', () => {
  assert.match(source, /const restoreGeneration = useRef\(0\)/);
  assert.match(source, /const restoreBotId = activeBot\?\.id/);
  assert.match(source, /requestId !== restoreGeneration\.current \|\| restoreBotId !== activeBotIdRef\.current/);
  assert.match(source, /requestId === restoreGeneration\.current && restoreBotId === activeBotIdRef\.current/);
});

test('Memory Timeline load and restore exceptions are sanitized before renderer display', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  for (const fallback of ['memory.timeline.loadError', 'memory.timeline.restoreError']) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(source.split(expected).length - 1, 1, `${fallback} uses display-only redaction`);
  }
  assert.equal((source.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 2);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
  assert.match(source, /requestId !== loadGeneration\.current \|\| id !== activeBotIdRef\.current/);
  assert.match(source, /requestId !== restoreGeneration\.current \|\| restoreBotId !== activeBotIdRef\.current/);
  const messages = [
    'Timeline load failed: Bearer INLINE_TIMELINE_TOKEN',
    'Version restore rejected api_key=INLINE_TIMELINE_KEY',
    'https://user:INLINE_TIMELINE_PASSWORD@timeline.example/restore',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_TIMELINE_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The timeline could not be refreshed. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
