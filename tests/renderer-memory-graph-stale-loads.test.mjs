import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/GraphView.tsx'),
  'utf8',
);

test('Memory Graph ignores stale bot/filter loads and does not clear the current loading state', () => {
  assert.match(SOURCE, /import \{ useEffect, useRef, useState \} from 'react';/);
  assert.match(SOURCE, /const loadRequestId = useRef\(0\);/);

  const loadStart = SOURCE.indexOf('const load = async (id: string | null) => {');
  const effectStart = SOURCE.indexOf('useEffect(() => {', loadStart);
  assert.notEqual(loadStart, -1, 'GraphView load callback remains present');
  assert.notEqual(effectStart, -1, 'GraphView load effect remains present');
  const load = SOURCE.slice(loadStart, effectStart);

  assert.match(load, /const requestId = \+\+loadRequestId\.current;/);
  const staleGuards = load.match(/if \(requestId !== loadRequestId\.current\) return;/g) ?? [];
  assert.equal(staleGuards.length, 2, 'stale success and failure responses must both be ignored');
  assert.match(load, /if \(requestId === loadRequestId\.current\) setLoading\(false\);/);

  const responseGuard = load.indexOf('if (requestId !== loadRequestId.current) return;');
  const firstStateWrite = load.indexOf('setFacts(factList)');
  assert.ok(responseGuard >= 0 && responseGuard < firstStateWrite, 'stale data must be rejected before any state writes');
});

test('Memory Graph invalidates pending loads when the active bot/filter effect is replaced or unmounted', () => {
  assert.match(
    SOURCE,
    /return \(\) => \{\s*loadRequestId\.current \+= 1;\s*\};/,
  );
  assert.match(SOURCE, /\}, \[botId, statusFilter\]\);/);
  assert.match(SOURCE, /const reload = \(\) => load\(botId\);/);
});
