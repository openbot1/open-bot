import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Fleet Console serializes every mutation with a synchronous ref-backed lock', () => {
  const view = read('apps/desktop/src/renderer/components/FleetConsoleView.tsx');

  assert.match(view, /const mutationLockRef = useRef\(false\)/, 'the lock must close the same-render dispatch window');
  assert.match(
    view,
    /function beginMutation\(\): boolean \{\s*if \(mutationLockRef\.current\) return false;\s*mutationLockRef\.current = true;\s*setBusy\(true\);\s*return true;/,
    'acquisition must synchronously set the ref before any async IPC work',
  );
  assert.match(
    view,
    /function endMutation\(\): void \{\s*mutationLockRef\.current = false;\s*setBusy\(false\);\s*\}/,
    'release must clear the ref and re-enable controls',
  );

  const handler = (name, next) => {
    const pattern = new RegExp(`async function ${name}\\([\\s\\S]*?\\n  }(?=\\n\\n  (?:async function|function) ${next})`);
    return view.match(pattern)?.[0] ?? '';
  };
  const mutations = [
    ['handleAddUser', 'handleSetRole'],
    ['handleSetRole', 'handleRemoveUser'],
    ['handleRemoveUser', 'handleSaveQuota'],
    ['handleSaveQuota', 'handleRemoveQuota'],
    ['handleRemoveQuota', 'function botName'],
  ];

  for (const [name, next] of mutations) {
    const source = handler(name, next);
    assert.ok(source, `${name} must remain discoverable`);
    assert.match(source, /beginMutation\(\)/, `${name} must acquire the synchronous lock`);
    assert.match(source, /finally\s*\{\s*endMutation\(\);\s*\}/, `${name} must release on success and failure`);
  }

  const roleSelect = view.match(/<select\s+value=\{user\.role\}[\s\S]*?\/>/)?.[0] ?? '';
  assert.match(roleSelect, /disabled=\{busy\}/, 'the role selector must be disabled while a mutation is pending');
  assert.match(view, /onClick=\{\(\) => void load\(\)\} disabled=\{loading \|\| busy\}/, 'refresh must not race a pending role or quota mutation');
});
