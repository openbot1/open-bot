import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/BotMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Bot Marketplace install, workspace install, collection install and rating share one action lock', () => {
  assert.match(source, /const actionInFlight = useRef\(false\)/);
  assert.match(source, /const actionGeneration = useRef\(0\)/);
  assert.match(source, /const beginAction = \(label: string\): number \| null =>/);
  assert.match(source, /if \(!mountedRef\.current \|\| actionInFlight\.current\) return null;/);
  for (const name of ['handleInstall','handleRate','handleInstallToWorkspace','handleInstallCollection']) {
    const start = source.indexOf(`async function ${name}`);
    const next = source.indexOf('\n  async function ', start + 10);
    const handler = source.slice(start, next < 0 ? source.length : next);
    assert.match(handler, /beginAction\(/);
    assert.match(handler, /finishAction\(requestId\)/);
  }
});

test('late Bot Marketplace action results and errors are guarded by mount/action generation', () => {
  assert.match(source, /const isCurrentAction = \(requestId: number\): boolean =>/);
  assert.match(source, /if \(!isCurrentAction\(requestId\)\) return;/);
  assert.match(source, /if \(isCurrentAction\(requestId\)\) \{\s*setActionError/);
  assert.match(source, /actionGeneration\.current \+= 1;\s*actionInFlight\.current = false;/);
});

test('post-install refresh uses the latest search callback rather than a stale closure', () => {
  assert.match(source, /const searchRef = useRef\(search\);\s*searchRef\.current = search;/);
  assert.equal((source.match(/await searchRef\.current\(\);/g) || []).length, 3);
});

test('all Bot Marketplace mutation controls respect one shared busy slot', () => {
  assert.match(source, /disabled=\{loading \|\| actionBusy !== null\}/);
  assert.match(source, /disabled=\{actionBusy !== null \|\| installingCollectionId === collection\.id\}/);
  assert.match(source, /disabled=\{actionBusy !== null \|\| installingId === entry\.id\}/);
  assert.match(source, /disabled=\{actionBusy !== null \|\| ratingId === entry\.id\}/);
});

test('parent catalog/search guards and per-entry version-history generations are retained', () => {
  assert.match(source, /searchParamsRef\.current = \{ query, category, sort \}/);
  assert.match(source, /requestParams\.query !== searchParamsRef\.current\.query/);
  assert.match(source, /const versionsGeneration = useRef<Record<string, number>>\(\{\}\)/);
  assert.match(source, /requestId === versionsGeneration\.current\[entry\.id\]/);
});
