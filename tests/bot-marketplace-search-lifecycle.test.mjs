import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/BotMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Bot Marketplace search applies only the latest mounted query/category/sort result', () => {
  for (const marker of [
    'const searchGenerationRef = useRef(0);',
    'const searchInputKeyRef = useRef(searchInputKey);',
    'searchInputKeyRef.current === targetSearchInputKey',
    'const requestId = ++searchGenerationRef.current;',
    'const isCurrent = () => mountedRef.current && searchGenerationRef.current === requestId;',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setLoading(false);',
  ]) assert.ok(source.includes(marker), 'missing marketplace search guard: ' + marker);
});

test('Bot Marketplace catalog results are mounted-only and workspace selection no longer retriggers catalog load', () => {
  assert.ok(source.includes('const catalogGenerationRef = useRef(0);'));
  assert.ok(source.includes('const isCurrent = () => mountedRef.current && catalogGenerationRef.current === requestId;'));
  assert.ok(source.includes('const installWorkspaceIdRef = useRef(installWorkspaceId);'));
  assert.ok(source.includes('installWorkspaceIdRef.current = fleet[0].workspace.id;'));
  assert.ok(source.includes('  }, []);'));
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*catalogGenerationRef\.current \+= 1;\s*searchGenerationRef\.current \+= 1;/);
});

test('Bot Marketplace action completions do not update detached renderer state', () => {
  for (const marker of [
    'if (mountedRef.current) setActionError(redactBotMarketplaceErrorMessage(err, t(\'botMarketplace.installError\')));',
    'if (mountedRef.current) setInstallingId(null);',
    'if (!mountedRef.current) return;\n      setEntries((prev) =>',
    'if (mountedRef.current && versions) setVersionsByEntry',
    'if (mountedRef.current) setRatingId(null);',
    'if (mountedRef.current) setInstallingCollectionId(null);',
  ]) assert.ok(source.includes(marker), 'missing marketplace action lifecycle guard: ' + marker);
});
