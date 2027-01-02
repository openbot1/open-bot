import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentTeamsView.tsx', import.meta.url),
  'utf8',
);

test('Agent Teams ignores stale detail responses after selection changes or unmount', () => {
  assert.ok(source.includes('const detailRequestRef = useRef(0);'));
  assert.ok(source.includes('const requestId = ++detailRequestRef.current;'));
  assert.ok(source.includes('const isCurrent = () => detailRequestRef.current === requestId;'));
  assert.match(source, /return \(\) => \{\s*detailRequestRef\.current \+= 1;\s*\};/);
  assert.match(source, /if \(!isCurrent\(\)\) return;\s*if \(value\) setDetail\(value\);/);
});

test('Agent Teams reports detail loading and failure through live regions', () => {
  assert.ok(source.includes('const [detailLoading, setDetailLoading] = useState(false);'));
  assert.ok(source.includes('const [detailError, setDetailError] = useState<string | null>(null);'));
  assert.match(source, /\.catch\(\(\) => \{\s*if \(isCurrent\(\)\) setDetailError\(t\('teamsV109\.loadError'\)\);/);
  assert.ok(source.includes('role="status" aria-live="polite" aria-atomic="true"'));
  assert.ok(source.includes("{loading || detailLoading ? t('teamsV109.loading') : ''}"));
  assert.ok(!source.includes('<p role="status" aria-live="polite">'));
  assert.ok(source.includes('<p role="alert" aria-live="assertive">{detailError}</p>'));
});

test('Agent Teams treats an unavailable detail IPC result as a visible error, not an endless loading state', () => {
  assert.match(source, /if \(!isCurrent\(\)\) return;\s*if \(value\) setDetail\(value\);\s*else setDetailError\(t\('teamsV109\.loadError'\)\);/);
});
