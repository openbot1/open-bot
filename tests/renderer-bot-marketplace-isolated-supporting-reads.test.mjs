import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/BotMarketplaceView.tsx', import.meta.url),
  'utf8',
);
const loadCatalog = source.slice(
  source.indexOf('const loadCatalog = useCallback'),
  source.indexOf('\n  const search = useCallback', source.indexOf('const loadCatalog = useCallback')),
);

test('Bot Marketplace supporting reads settle and publish independently', () => {
  assert.match(loadCatalog, /const catalogTask = callOpenBot<MarketplaceV2EntryView\[]>/);
  assert.match(loadCatalog, /const collectionsTask = callOpenBot<MarketplaceCollectionView\[]>/);
  assert.match(loadCatalog, /const workspacesTask = callOpenBot<FleetStatusView\[]>/);
  assert.match(loadCatalog, /await Promise\.all\(\[catalogTask, collectionsTask, workspacesTask\]\)/);
  assert.equal((loadCatalog.match(/\.catch\(\(\) => \{/g) || []).length, 3);
});

test('each supporting result has its own current-request guard before publishing', () => {
  assert.equal((loadCatalog.match(/if \(!isCurrent\(\) \|\| !/g) || []).length, 3);
  assert.match(loadCatalog, /setCategories\(\[\.\.\.new Set\(catalog\.map\(\(e\) => e\.category\)\)\]\.sort\(\)\)/);
  assert.match(loadCatalog, /setCollections\(cols\)/);
  assert.match(loadCatalog, /setWorkspaces\(fleet\)/);
});

test('a failure in one optional IPC is handled locally instead of hiding other snapshots', () => {
  assert.match(loadCatalog, /catalogTask[\s\S]*?\.catch\(\(\) => \{[\s\S]*?collectionsTask[\s\S]*?\.catch\(\(\) => \{[\s\S]*?workspacesTask[\s\S]*?\.catch\(\(\) => \{/);
  assert.doesNotMatch(loadCatalog, /try \{[\s\S]*?Promise\.all\(\[[^\]]*listMarketplaceV2[^\]]*listMarketplaceCollections[^\]]*listFleet/);
});
