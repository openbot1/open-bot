import test from 'node:test';
import ts from 'typescript';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(
  path.join(root, 'apps', 'desktop', 'src', 'renderer', 'components', 'RunReplayView.tsx'),
  'utf8',
);

const HELPER = readFileSync(
  path.join(root, 'apps', 'desktop', 'src', 'renderer', 'components', 'toolEventRedaction.ts'),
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

test('run replay verification and replay responses are scoped to the selected-run generation', () => {
  const helperStart = source.indexOf('  const loadRunDetails = useCallback(');
  const effectStart = source.indexOf('// Load events + verify + replay when the run or filter changes.');
  assert.ok(helperStart >= 0 && effectStart > helperStart, 'shared detail loader precedes selected-run effect');
  const helper = source.slice(helperStart, effectStart);

  const verifyStart = helper.indexOf("callOpenBot<RunLogVerificationView | null>('runlog:verify'");
  const replayStart = helper.indexOf("callOpenBot<RunReplayStateView | null>('runlog:replay'");
  assert.ok(verifyStart >= 0 && replayStart > verifyStart, 'both asynchronous detail requests remain present');
  const verify = helper.slice(verifyStart, replayStart);
  const replay = helper.slice(replayStart);
  assert.match(verify, /if \(gen !== loadGenRef\.current\) return;/);
  assert.match(verify, /if \(v !== null\) setVerification\(v\);/);
  assert.match(replay, /if \(gen !== loadGenRef\.current\) return;/);
  assert.match(replay, /if \(r !== null\) setReplay\(r\);/);
});

test('run changes and explicit refresh both reload detail data under a fresh generation', () => {
  const effectStart = source.indexOf('// Load events + verify + replay when the run or filter changes.');
  const refreshStart = source.indexOf('  const refreshAll = useCallback(', effectStart);
  const actionsEnd = source.indexOf('  const doPauseResume = useCallback(', refreshStart);
  assert.ok(effectStart >= 0 && refreshStart > effectStart && actionsEnd > refreshStart);
  const effect = source.slice(effectStart, refreshStart);
  const refresh = source.slice(refreshStart, actionsEnd);
  assert.match(effect, /loadGenRef\.current\s*\+=\s*1;\s*const gen = loadGenRef\.current;/);
  assert.match(effect, /loadRunDetails\(selectedRunId, gen\);/);
  assert.match(effect, /\[selectedRunId, loadPage, loadRunDetails\]/);
  assert.match(refresh, /loadGenRef\.current\s*\+=\s*1;\s*const gen = loadGenRef\.current;/);
  assert.match(refresh, /loadRunDetails\(selectedRunId, gen\);/);
  assert.match(refresh, /\[loadRuns, loadPage, loadRunDetails, selectedRunId\]/);
});

test('run-list refreshes ignore stale responses and settle state only for the newest request', () => {
  const start = source.indexOf('  const loadRuns = useCallback(async () => {');
  const end = source.indexOf('\n\n  useEffect(() => {', start);
  assert.ok(start >= 0 && end > start, 'run-list loader remains identifiable');
  const loader = source.slice(start, end);
  assert.match(loader, /const gen = \+\+runsLoadGenRef\.current;/);
  const awaitAt = loader.indexOf("await callOpenBot<RunLogMetaView[]>('runlog:list'");
  const responseGuardAt = loader.indexOf('if (gen !== runsLoadGenRef.current) return;', awaitAt);
  assert.ok(awaitAt >= 0 && responseGuardAt > awaitAt, 'stale list responses are discarded before state mutation');
  assert.match(loader, /catch \(e\) \{\s*if \(gen !== runsLoadGenRef\.current\) return;/);
  assert.match(loader, /finally \{\s*if \(gen === runsLoadGenRef\.current\) setRunsLoading\(false\);/);
});

test('unmount invalidates pending run-list and selected-run IPC continuations', () => {
  assert.match(source, /import \{[^}]*useLayoutEffect[^}]*\} from 'react'/);
  const start = source.indexOf('  useLayoutEffect(() => () => {');
  const end = source.indexOf('  }, []);', start);
  assert.ok(start >= 0 && end > start, 'unmount invalidation layout effect is present');
  const cleanup = source.slice(start, end);
  assert.match(cleanup, /loadGenRef\.current\s*\+=\s*1;/);
  assert.match(cleanup, /runsLoadGenRef\.current\s*\+=\s*1;/);
});
test('selection and filter changes invalidate pending RunReplay reads during layout cleanup', () => {
  assert.match(
    source,
    /useLayoutEffect\(\(\) => \(\) => \{\s*loadGenRef\.current \+= 1;\s*\}, \[selectedRunId, loadPage, loadRunDetails\]\)/,
    'selection and event-filter changes invalidate page/detail generations before passive effects',
  );
  assert.match(
    source,
    /useLayoutEffect\(\(\) => \(\) => \{\s*runsLoadGenRef\.current \+= 1;\s*\}, \[selectedRunId, t\]\)/,
    'selected-run changes invalidate a pending run-list callback before passive effects',
  );
});

test('RunReplay list/page/action error messages are sanitized before renderer display', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  const expected = "setError(String(redactToolEventValue(e instanceof Error ? e.message : t('runlog.loadError'))));";
  assert.equal(source.split(expected).length - 1, 5, 'all five runlog error paths use display-only redaction');
  assert.equal((source.match(/setError\(String\(redactToolEventValue\(e instanceof Error/g) ?? []).length, 5);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
  assert.ok(source.includes('if (gen !== runsLoadGenRef.current) return;'));
  assert.ok(source.includes('if (gen !== loadGenRef.current) return;'));
  const messages = [
    'Run replay failed: Bearer INLINE_RUNLOG_TOKEN',
    'Replay action rejected api_key=INLINE_RUNLOG_KEY',
    'https://user:INLINE_RUNLOG_PASSWORD@runlog.example/replay',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_RUNLOG_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The selected run could not be replayed. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
