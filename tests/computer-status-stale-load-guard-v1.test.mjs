import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../apps/desktop/src/renderer/components/ComputerStatusPanel.tsx', import.meta.url), 'utf8');

test('computer status reads are sequenced and stale IPC results cannot update state', () => {
  assert.match(source, /const requestSequence = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+requestSequence\.current/);
  assert.match(source, /const isCurrent = \(\) => requestSequence\.current === requestId/);
  assert.match(source, /const res = await window\.openBot\.getComputerStatus\(\{ botId, workspaceDir \}\);\s*if \(!isCurrent\(\)\) return;\s*setStatus\(res\);/);
  assert.match(source, /catch \{\s*if \(!isCurrent\(\)\) return;\s*setStatus\(null\);\s*setError\(t\('computerStatus\.error'\)\);/);
  assert.match(source, /finally \{\s*if \(isCurrent\(\)\) setLoading\(false\);\s*\}/);
});

test('changing workspace clears old status before paint and invalidates the previous request', () => {
  const effectStart = source.indexOf('useLayoutEffect(() => {');
  const effectEnd = source.indexOf('}, [botId, workspaceDir]);', effectStart);
  assert.ok(effectStart >= 0 && effectEnd > effectStart, 'workspace layout effect exists');
  const effect = source.slice(effectStart, effectEnd)
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\s+/g, ' ');
  assert.match(effect, /useLayoutEffect\(\(\) => \{ setStatus\(null\); void load\(\); return \(\) => \{ requestSequence\.current \+= 1;/);
  assert.match(source, /\}, \[botId, workspaceDir\]\);/);
});

test('a missing computer-status IPC handler exits loading with a visible localized error', () => {
  assert.match(source, /if \(typeof window\.openBot\.getComputerStatus !== 'function'\) \{[\s\S]*?setError\(t\('computerStatus\.error'\)\);\s*setLoading\(false\);/);
});


test('computer status has a persistent polite live region independent of loading branches', () => {
  assert.match(source, /<p className="hint" role="status" aria-live="polite" aria-atomic="true">\s*\{loading \? t\('computerStatus\.loading'\) : ''\}\s*<\/p>/);
  assert.doesNotMatch(source, /if \(loading && !status\)\s*\{\s*return/);
  assert.match(source, /\{error && \([\s\S]*?role="alert"/);
  assert.match(source, /\{status && \([\s\S]*?data-testid="computer-status-panel"/);
});
