import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Agent Marketplace publishes only the newest templates/published catalog bundle', () => {
  assert.match(source, /const catalogLoadGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+catalogLoadGeneration\.current/);
  assert.match(
    source,
    /const \[tpls, pubs\] = await Promise\.all\([\s\S]*?\);\s*if \(!mountedRef\.current \|\| requestId !== catalogLoadGeneration\.current\) return;\s*setTemplates\(tpls\);\s*setPublished\(pubs\)/,
  );
});

test('Agent Marketplace stale errors and loading completions are ignored', () => {
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== catalogLoadGeneration\.current\) return;\s*setError/);
  assert.match(source, /if \(mountedRef\.current && requestId === catalogLoadGeneration\.current\) setLoading\(false\)/);
});

test('Agent Marketplace invalidates catalog requests when the view unmounts', () => {
  assert.match(
    source,
    /mountedRef\.current = false;\s*catalogLoadGeneration\.current \+= 1;/,
  );
});

test('Agent Marketplace preview modal keyboard accessibility remains intact', () => {
  assert.match(source, /role="dialog"\s+aria-modal="true"\s+aria-labelledby=\{previewTitleId\}/);
  assert.match(source, /previewCloseRef\.current\?\.focus\(\)/);
  assert.match(source, /canRestoreFocus\(opener\)/);
});
