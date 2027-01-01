import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ComputersView.tsx', import.meta.url),
  'utf8',
);
const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ComputersView.css', import.meta.url),
  'utf8',
);

test('Computers loading announcement remains mounted and updates after loading state changes', () => {
  assert.match(
    source,
    /<span className="computers-view__live-status" data-testid="computers-loading-announcement" role="status" aria-live="polite" aria-atomic="true">\{workspaceLiveStatus\}<\/span>/,
  );
  assert.match(source, /const \[workspaceLiveStatus, setWorkspaceLiveStatus\] = useState\(''\);/);
  assert.match(
    source,
    /useEffect\(\(\) => \{\s*setWorkspaceLiveStatus\(\s*probeLoading \? t\('computers\.probing'\) : computersLoading \? t\('computers\.loading'\) : '',\s*\);\s*\}, \[probeLoading, computersLoading, t\]\);/,
  );
  assert.doesNotMatch(source, /probeLoading\s*\?\s*\(\s*<p[^>]*role="status"/);
  assert.match(source, /<p className="computers-view__empty" aria-hidden="true">\{t\('computers\.probing'\)\}<\/p>/);
  assert.match(source, /<p aria-hidden="true">\{t\('computers\.loading'\)\}<\/p>/);
});
