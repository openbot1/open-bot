import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/PlanView.tsx'),
  'utf8',
);

test('PlanView preserves plan ids updated by live events while list/resume hydration is pending', () => {
  assert.match(VIEW, /const observedRunPlanEventIdsRef = useRef<Set<string>>\(new Set\(\)\);/);
  assert.match(
    VIEW,
    /const remoteViews = \[\.\.\.listed\.plans, \.\.\.resumedViews, \.\.\.untouchedViews\];\s*setStore\(\(prev\) => \{[\s\S]*?const observedIds = observedRunPlanEventIdsRef\.current;\s*const untouchedByEvents = remoteViews\.filter\([\s\S]*?!observedIds\.has\(view\.plan\.id\)/,
    'a delayed initial list/resume result cannot replace plans already updated by live events',
  );
  assert.match(
    VIEW,
    /observedRunPlanEventIdsRef\.current\.add\(event\.planId\);\s*setStore\(\(prev\) => applyPlanEvent/,
    'live plan event ids are recorded before scheduling their store update',
  );
  assert.match(
    VIEW,
    /const known = new Set\(\[[\s\S]*?\.\.\.observedIds,[\s\S]*?\]\);/,
    'event-updated plans are not incorrectly cleared by stale server-list reconciliation',
  );
});

test('PlanView cancels async hydration state updates after effect cleanup', () => {
  assert.match(VIEW, /let cancelled = false;/);
  assert.match(VIEW, /if \(cancelled\) return;\s*let resumedIds/);
  assert.match(VIEW, /if \(cancelled\) return prev;/);
  assert.match(VIEW, /if \(!cancelled\) setNotice\(t\('planner\.loadError'\)\);/);
  assert.match(VIEW, /if \(!cancelled\) setTemplates\(found\);/);
  assert.match(VIEW, /return \(\) => \{\s*cancelled = true;[\s\S]*?unsubscribe\?\.\(\);/);
  assert.doesNotMatch(VIEW, /runLoadedRef/);
});
