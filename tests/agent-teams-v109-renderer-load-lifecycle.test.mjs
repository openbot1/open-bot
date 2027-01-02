import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentTeamsView.tsx', import.meta.url),
  'utf8',
);

test('Agent Teams v1 list refresh is last-request-wins and independent of selection', () => {
  for (const marker of [
    'const listGenerationRef = useRef(0);',
    'const requestId = ++listGenerationRef.current;',
    'const isCurrent = () => mountedRef.current && listGenerationRef.current === requestId;',
    'selectedIdRef.current = next[0].id;',
    '  }, [t]);',
  ]) assert.ok(source.includes(marker), 'missing Agent Teams list lifecycle guard: ' + marker);
});

test('Agent Teams v1 detail is cleared and owned by the current selected team', () => {
  for (const marker of [
    'const detailGenerationRef = useRef(0);',
    'const isCurrent = () => mountedRef.current && selectedIdRef.current === teamId && detailGenerationRef.current === requestId;',
    'setDetail(null);\n    setDetailError(null);\n    setDetailLoading(true);',
    'if (isCurrent()) setDetailError(t(\'teamsV109.loadError\'));',
    'if (isCurrent()) setDetailLoading(false);',
    'onClick={() => void loadDetail(selectedId!)}',
  ]) assert.ok(source.includes(marker), 'missing Agent Teams detail guard: ' + marker);
});

test('Agent Teams v1 invalidates pending list/detail reads on unmount and selection changes', () => {
  assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*listGenerationRef\.current \+= 1;\s*detailGenerationRef\.current \+= 1;/);
  assert.match(source, /void loadDetail\(selectedId\);\s*return \(\) => \{\s*detailGenerationRef\.current \+= 1;/);
});
