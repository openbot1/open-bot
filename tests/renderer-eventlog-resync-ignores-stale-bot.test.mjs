import test from 'node:test';
import ts from 'typescript';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(
  path.join(root, 'apps', 'desktop', 'src', 'renderer', 'components', 'EventLogView.tsx'),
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

test('event-log tail resync is scoped to the current bot and filter before mutating state', () => {
  assert.match(source, /import \{[^}]*useLayoutEffect[^}]*\} from 'react'/);
  assert.match(
    source,
    /const resyncScopeRef = useRef\(\{ botId: selectedBotId, kinds: activeKinds \}\);\s*useLayoutEffect\(\(\) => \{\s*resyncScopeRef\.current = \{ botId: selectedBotId, kinds: activeKinds \};\s*return \(\) => \{\s*(?:\/\/[^
]*
\s*)*loadGenRef\.current \+= 1;/,
    'resync scope is mirrored after commit and pending loads are invalidated when that scope is cleaned up',
  );
  const start = source.indexOf('  const resyncFromLog = useCallback(');
  const end = source.indexOf('\n\n  // Harness status line', start);
  assert.ok(start >= 0 && end > start, 'resync callback remains identifiable');
  const resync = source.slice(start, end);
  assert.match(resync, /const gen = loadGenRef\.current;/);
  assert.match(resync, /const botId = selectedBotId;/);
  assert.match(resync, /const activeKindsAtStart = activeKinds;/);
  const awaitAt = resync.indexOf('const res = await callOpenBot');
  const guardAt = resync.indexOf('gen !== loadGenRef.current', awaitAt);
  assert.ok(awaitAt >= 0 && guardAt > awaitAt, 'stale scope is checked after the IPC read');
  assert.match(resync, /botId !== resyncScopeRef\.current\.botId/);
  assert.match(resync, /activeKindsAtStart !== resyncScopeRef\.current\.kinds/);
});

test('live subscriptions reject callbacks from a prior committed bot/filter scope', () => {
  assert.match(source, /const liveSubscriptionGenRef = useRef\(0\)/);
  assert.match(
    source,
    /useLayoutEffect\(\(\) => \{\s*liveSubscriptionGenRef\.current \+= 1;\s*return \(\) => \{\s*liveSubscriptionGenRef\.current \+= 1;/,
    'live subscription generations are invalidated in layout cleanup before passive cleanup',
  );
  const liveStart = source.indexOf('  useEffect(() => {\n    if (!liveTail || !selectedBotId)');
  const liveEnd = source.indexOf('  // Periodic + focus resync', liveStart);
  assert.ok(liveStart >= 0 && liveEnd > liveStart, 'live subscription effect remains identifiable');
  const live = source.slice(liveStart, liveEnd);
  assert.match(live, /const subscriptionGen = liveSubscriptionGenRef\.current;/);
  assert.match(live, /const isCurrentSubscription = \(\) => !stopped && liveSubscriptionGenRef\.current === subscriptionGen;/);
  assert.match(live, /if \(!isCurrentSubscription\(\) \|\| event\.threadId !== selectedBotId\) return;/);
});

test('a stale resync cannot block or release a newer generation lock', () => {
  const start = source.indexOf('  const resyncFromLog = useCallback(');
  const end = source.indexOf('\n\n  // Harness status line', start);
  const resync = source.slice(start, end);
  assert.match(resync, /if \(resyncingGenRef\.current === gen\) return;/);
  assert.match(resync, /resyncingGenRef\.current = gen;/);
  assert.match(
    resync,
    /finally \{\s*if \(resyncingGenRef\.current === gen\) \{\s*resyncingGenRef\.current = null;\s*\}\s*\}/,
  );
});

test('EventLog load/resync exceptions are sanitized after the current-generation guard', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  const expected = "setError(String(redactToolEventValue(e instanceof Error ? e.message : t('eventlog.loadError'))));";
  assert.equal(source.split(expected).length - 1, 1);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
  const catchAt = source.indexOf('catch (e) {');
  const guardAt = source.indexOf('if (gen !== loadGenRef.current) return;', catchAt);
  const setterAt = source.indexOf(expected, catchAt);
  assert.ok(guardAt > catchAt && setterAt > guardAt, 'stale generation is discarded before sanitized error is published');
  const messages = [
    'EventLog resync failed: Bearer INLINE_EVENTLOG_TOKEN',
    'api_key=INLINE_EVENTLOG_KEY',
    'https://user:INLINE_EVENTLOG_PASSWORD@eventlog.example/resync',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_EVENTLOG_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The event log could not be refreshed. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
