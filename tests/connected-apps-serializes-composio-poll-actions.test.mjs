import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/settings/useConnectedApps.ts', import.meta.url),
  'utf8',
);

test('Composio poll actions serialize through one synchronous in-flight guard', () => {
  assert.match(source, /const composioPollActionInFlight = useRef\(false\)/);
  assert.match(source, /if \(!mountedRef\.current \|\| composioPollActionInFlight\.current\) return;/);
  assert.match(source, /composioPollActionInFlight\.current = true;/);
  assert.match(source, /composioPollActionInFlight\.current = false;/);
});

test('Composio poll actions invalidate older status-loader snapshots', () => {
  assert.match(source, /const requestId = \+\+composioPollLoadGeneration\.current/);
  assert.match(source, /requestId !== composioPollLoadGeneration\.current/);
  assert.match(source, /if \(!mountedRef\.current \|\| requestId !== composioPollLoadGeneration\.current\) return;/);
});

test('Composio poll action busy state only clears from the current mounted hook', () => {
  assert.match(source, /finally \{\s*composioPollActionInFlight\.current = false;\s*if \(mountedRef\.current\) setComposioPollBusy\(false\);\s*\}/);
});

test('Composio poll configuration and manual poll all use the shared guarded lifecycle', () => {
  for (const name of ['pollComposioNow', 'setComposioPollEnabled', 'setComposioPollInterval']) {
    const start = source.indexOf(`const ${name} = async`);
    assert.ok(start >= 0, `expected ${name}`);
    const next = source.indexOf('\n  const ', start + 10);
    const handler = source.slice(start, next < 0 ? source.length : next);
    assert.match(handler, /composioPollActionInFlight\.current = true/);
    assert.match(handler, /\+\+composioPollLoadGeneration\.current/);
    assert.match(handler, /if \(!mountedRef\.current \|\| requestId !== composioPollLoadGeneration\.current\) return;/);
  }
});
