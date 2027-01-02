import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ModelPicker.tsx', import.meta.url),
  'utf8',
);

test('Model Picker rail reads are scoped to the latest provider/filter selection', () => {
  for (const marker of [
    'const railLoadGenerationRef = useRef(0);',
    'const requestId = ++railLoadGenerationRef.current;',
    'providerIdRef.current === targetProviderId && disabledKeyRef.current === targetDisabledKey && railLoadGenerationRef.current === requestId',
    'if (!isCurrent()) return;',
  ]) assert.ok(source.includes(marker), 'missing Model Picker rail guard: ' + marker);
});

test('Model Picker refresh status cannot leak across provider changes or unmount', () => {
  assert.ok(source.includes('const refreshStatusGenerationRef = useRef(0);'));
  assert.ok(source.includes('setRefreshInfo(null);'));
  assert.ok(source.includes('providerIdRef.current === providerId && refreshStatusGenerationRef.current === requestId'));
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*railLoadGenerationRef\.current \+= 1;\s*refreshStatusGenerationRef\.current \+= 1;\s*modelRefreshGenerationRef\.current \+= 1;/);
});

test('Model Picker provider refresh/redetect actions ignore stale completions', () => {
  assert.ok(source.includes('const requestId = ++modelRefreshGenerationRef.current;'));
  assert.ok(source.includes('if (isCurrent()) setRefreshingModels(false);'));
  assert.ok(source.includes('if (mountedRef.current) setRedetecting(false);'));
});
