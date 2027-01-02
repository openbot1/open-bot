import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/TeamView.tsx', import.meta.url),
  'utf8',
);

test('TeamView retries are last-request-wins and mounted-only', () => {
  for (const marker of [
    'const loadGenerationRef = useRef(0);',
    'const requestId = ++loadGenerationRef.current;',
    'const isCurrent = () => mountedRef.current && loadGenerationRef.current === requestId;',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setLoading(false);',
  ]) assert.ok(source.includes(marker), 'missing TeamView lifecycle guard: ' + marker);
});

test('TeamView stops its staged best-effort IPC chain when the request becomes stale', () => {
  for (const marker of [
    "if (!isCurrent()) return;\n    try {\n      const ws = await callOpenBot",
    'if (!isCurrent()) return;\n    try {\n      const accounts = await callOpenBot',
    "if (!isCurrent()) return;\n    try {\n      const ns = await callOpenBot",
  ]) assert.ok(source.includes(marker), 'staged IPC chain must stop after invalidation');
});

test('TeamView invalidates all pending stages on unmount', () => {
  assert.match(source, /mountedRef\.current = true;\s*void load\(\);[\s\S]*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;/);
});
