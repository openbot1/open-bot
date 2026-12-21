import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/EventStreamView.tsx', import.meta.url),
  'utf8',
);

test('Event Stream ignores late results and errors from superseded filter requests', () => {
  assert.match(source, /const requestGenerationRef = useRef\(0\);/);
  assert.match(source, /const generation = \+\+requestGenerationRef\.current;/);
  assert.match(source, /if \(generation !== requestGenerationRef\.current\) return;/);
  assert.match(source, /if \(generation === requestGenerationRef\.current\) setLoading\(false\);/);
});

test('Event Stream invalidates pending requests when filters change or the view unmounts', () => {
  const effectStart = source.indexOf('useEffect(() => {\n    void loadStream();');
  const effectEnd = source.indexOf('\n  }, [loadStream]);', effectStart);
  const effect = source.slice(effectStart, effectEnd);
  assert.ok(effectStart >= 0 && effectEnd > effectStart, 'loadStream effect must exist');
  assert.match(effect, /return \(\) => \{\s*requestGenerationRef\.current \+= 1;\s*\};/);
});
