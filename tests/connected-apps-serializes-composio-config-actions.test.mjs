import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/settings/useConnectedApps.ts', import.meta.url),
  'utf8',
);

test('Composio config mutations share a synchronous single-flight guard', () => {
  assert.match(source, /const composioMutationInFlight = useRef\(false\)/);
  assert.match(source, /const beginComposioMutation = \(\): boolean => \{\s*if \(!mountedRef\.current \|\| composioMutationInFlight\.current\) return false;/);
  assert.match(source, /const finishComposioMutation = \(\) => \{\s*composioMutationInFlight\.current = false;/);
});

test('Composio source/app/key/user-id operations use the shared guard', () => {
  const names = [
    'toggleComposioEnabled',
    'toggleComposioApp',
    'saveComposioKey',
    'clearComposioKey',
    'saveComposioUserId',
    'clearComposioUserId',
  ];
  for (const name of names) {
    const start = source.indexOf(`const ${name} = async`);
    assert.ok(start >= 0, `expected ${name}`);
    const next = source.indexOf('\n  const ', start + 10);
    const handler = source.slice(start, next < 0 ? source.length : next);
    assert.match(handler, /if \(!beginComposioMutation\(\)\) return;/);
    assert.match(handler, /finally \{\s*finishComposioMutation\(\);\s*\}/);
  }
});

test('Composio mutation results and errors are ignored after hook unmount', () => {
  assert.match(source, /if \(!mountedRef\.current\) return;\s*await applyComposioState/);
  assert.match(source, /if \(!mountedRef\.current\) return;\s*setComposioError/);
  assert.match(source, /if \(mountedRef\.current\) setComposioBusy\(false\)/);
});

test('Composio key and user-id drafts clear only after a mounted successful save', () => {
  assert.match(source, /await callOpenBot<ComposioStateView>\('composio:set-key'[\s\S]*?\);\s*if \(!mountedRef\.current\) return;\s*setComposioKeyDraft\(''\)/);
  assert.match(source, /await callOpenBot<ComposioStateView>\('composio:set-user-id'[\s\S]*?\);\s*if \(!mountedRef\.current\) return;\s*setComposioUserIdDraft\(''\)/);
});
