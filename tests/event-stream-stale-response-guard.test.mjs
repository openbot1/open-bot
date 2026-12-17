import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const styles = readFileSync(new URL('../apps/desktop/src/renderer/styles.css', import.meta.url), 'utf8');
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

test('Event Stream announces loading and settled summary updates to assistive technology', () => {
  assert.match(source, /className="event-stream-data" aria-busy=\{loading\}/);
  assert.match(source, /className="panel event-stream-view"/);
  assert.match(source, /className="event-stream-message" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(source, /className="event-stream-summary-stats" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(source, /className="event-stream-message is-error" role="alert"/);
});

test('Event Stream result wrapper retains professional event-card styling', () => {
  assert.match(styles, /\.event-stream-data > \.event-stream-event\s*\{[^}]*background: var\(--bg-panel\)[^}]*border: 1px solid var\(--border\)/s);
  assert.doesNotMatch(styles, /\.event-stream-view > \.event-stream-event/);
});
