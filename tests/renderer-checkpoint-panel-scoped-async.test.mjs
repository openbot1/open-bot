import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/CheckpointPanel.tsx'),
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

test('checkpoint list results are owned by the current bot and latest request', () => {
  assert.match(VIEW, /const botIdRef = useRef\(botId\)/);
  assert.match(VIEW, /botIdRef\.current = botId/);
  assert.match(VIEW, /const visibleRuns = runsForBotId === botId \? runs : \[\]/);

  const start = VIEW.indexOf('  const load = useCallback');
  const end = VIEW.indexOf('\n  useEffect(() => {', start);
  const load = VIEW.slice(start, end);

  assert.match(load, /const requestedBotId = botId/);
  assert.match(load, /const requestId = \+\+loadRequestRef\.current/);
  assert.match(load, /window\.openBot\.listBotCheckpoints\(requestedBotId\)/);
  assert.match(load, /botIdRef\.current === requestedBotId/);
  assert.match(load, /loadRequestRef\.current === requestId/);
  assert.match(load, /if \(!isCurrent\(\)\) return;/);
  assert.match(load, /if \(isCurrent\(\)\) setLoading\(false\)/);
});

test('unmount invalidates pending checkpoint reads and replay operations', () => {
  assert.match(VIEW, /const mountedRef = useRef\(false\)/);
  assert.match(
    VIEW,
    /return \(\) => \{\s*mountedRef\.current = false;\s*loadRequestRef\.current \+= 1;\s*replayRequestRef\.current \+= 1;/,
  );
  assert.match(VIEW, /mountedRef\.current = true/);
});

test('late replay from a previous bot cannot append into the current chat', () => {
  const start = VIEW.indexOf('  const replay = async');
  const end = VIEW.indexOf('\n  return (', start);
  const replay = VIEW.slice(start, end);

  assert.match(replay, /const requestedBotId = botId/);
  assert.match(replay, /const requestId = \+\+replayRequestRef\.current/);
  assert.match(replay, /window\.openBot\.replayRun\(requestedBotId, runId, stepIndex\)/);
  assert.match(replay, /replayRequestRef\.current === requestId/);
  assert.match(replay, /if \(!isCurrent\(\)\) return;\s*onReplayedRef\.current\(res\.text\)/);
  assert.match(replay, /if \(isCurrent\(\)\) setReplaying\(''\)/);
});

test('changing the selected bot invalidates a pending replay and clears its busy state', () => {
  assert.match(
    VIEW,
    /useEffect\(\(\) => \{\s*replayRequestRef\.current \+= 1;\s*setReplaying\(''\);\s*setError\(''\);\s*void load\(\);\s*\}, \[load\]\)/,
  );
});

test('checkpoint list and replay errors are sanitized before the alert renders', () => {
  assert.ok(VIEW.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  for (const fallback of ['checkpoint.loadError', 'checkpoint.replayError']) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(VIEW.split(expected).length - 1, 1, `${fallback} uses display-only redaction`);
  }
  assert.equal((VIEW.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 2);
  assert.doesNotMatch(VIEW, /setError\(e instanceof Error \? e\.message/);
  assert.match(VIEW, /className="error" role="alert" aria-atomic="true"/);
  const messages = [
    'Checkpoint load failed: Bearer INLINE_CHECKPOINT_TOKEN',
    'Replay failed api_key=INLINE_CHECKPOINT_KEY',
    'https://user:INLINE_CHECKPOINT_PASSWORD@checkpoint.example/replay',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_CHECKPOINT_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The checkpoint could not be loaded. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
