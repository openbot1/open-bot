import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/A2aClientView.tsx', import.meta.url),
  'utf8',
);

test('A2A trusted-agent list refresh is mounted-only and last-request-wins', () => {
  for (const marker of [
    'const agentsLoadGenerationRef = useRef(0);',
    'const requestId = ++agentsLoadGenerationRef.current;',
    'const isCurrent = () => mountedRef.current && agentsLoadGenerationRef.current === requestId;',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setLoading(false);',
  ]) assert.ok(source.includes(marker), 'missing A2A list guard: ' + marker);
});

test('A2A invalidates list, verification, and trial work on unmount', () => {
  assert.match(source, /mountedRef\.current = true;[\s\S]*return \(\) => \{\s*mountedRef\.current = false;\s*agentsLoadGenerationRef\.current \+= 1;\s*verifyGenerationRef\.current \+= 1;\s*taskResultRequestRef\.current \+= 1;/);
});

test('A2A card verification only applies while its current request is mounted', () => {
  assert.ok(source.includes('const requestId = ++verifyGenerationRef.current;'));
  assert.ok(source.includes('const isCurrent = () => mountedRef.current && verifyGenerationRef.current === requestId;'));
  assert.ok(source.includes('if (isCurrent()) setVerifyResults((prev) => ({ ...prev, [agent.baseUrl]: checked }));'));
  assert.ok(source.includes('if (isCurrent()) setVerifyingUrl(null);'));
});

test('A2A trust and remove actions do not update renderer state after unmount', () => {
  assert.ok(source.includes('if (!mountedRef.current || !url.trim() || trusting) return;'));
  assert.ok(source.includes('if (!mountedRef.current) return;\n    const removesSelectedAgent'));
  assert.ok(source.includes('if (!mountedRef.current) return;\n      agentsLoadGenerationRef.current += 1;'));
});
