import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL('../apps/desktop/src/renderer/components/' + name, import.meta.url), 'utf8');
const v6 = read('FleetV6View.tsx');
const v8 = read('FleetV8View.tsx');

for (const [name, source, propName, setter] of [
  ['FleetV6View', v6, 'overviewProp', 'setOverview'],
  ['FleetV8View', v8, 'snapshotProp', 'setSnapshot'],
]) {
  test(name + ' refreshes are last-request-wins and mounted-only', () => {
    assert.ok(source.includes('const mountedRef = useRef(false);'));
    assert.ok(source.includes('const loadGenerationRef = useRef(0);'));
    assert.ok(source.includes('const requestId = ++loadGenerationRef.current;'));
    assert.ok(source.includes('const isCurrent = () => mountedRef.current && loadGenerationRef.current === requestId;'));
    assert.ok(source.includes('if (!isCurrent()) return;'));
    assert.ok(source.includes('if (isCurrent()) setLoading(false);'));
  });
  test(name + ' invalidates pending refreshes when unmounting or a parent snapshot takes ownership', () => {
    assert.match(source, /mountedRef\.current = true;\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;/);
    assert.ok(source.includes('loadGenerationRef.current += 1;'));
    assert.ok(source.includes(setter + '(' + propName + ')'));
  });
}

test('Fleet v6 exposes an in-panel retry when its dashboard read fails', () => {
  assert.ok(v6.includes('data-testid="fleet-v6-retry"'));
  assert.ok(v6.includes("onClick={() => void load()}"));
  assert.ok(v6.includes("t('fleetV6.refresh')"));
});
