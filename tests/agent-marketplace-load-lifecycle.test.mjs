import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Agent Marketplace catalog refresh is last-request-wins and preserves loaded-view semantics', () => {
  for (const marker of [
    'const loadGenerationRef = useRef(0);',
    'const requestId = ++loadGenerationRef.current;',
    'const isCurrent = () => mountedRef.current && loadGenerationRef.current === requestId;',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setLoading(false);',
    'if (!hasLoadedRef.current) setLoading(true);',
    'hasLoadedRef.current = true;',
  ]) assert.ok(source.includes(marker), 'missing Agent Marketplace load guard: ' + marker);
});

test('Agent Marketplace invalidates a pending catalog read on unmount', () => {
  assert.match(source, /mountedRef\.current = true;\s*void load\(\);[\s\S]*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;/);
});
