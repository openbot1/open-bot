import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(
  path.join(root, 'apps', 'desktop', 'src', 'renderer', 'components', 'EventLogView.tsx'),
  'utf8',
);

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
