import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Fleet Console serializes role changes with the shared mutation busy state', () => {
  const view = read('apps/desktop/src/renderer/components/FleetConsoleView.tsx');
  const roleHandler = view.match(/async function handleSetRole\([\s\S]*?\n  }(?=\n\n  async function handleRemoveUser)/)?.[0] ?? '';
  const roleSelect = view.match(/<select\s+value=\{user\.role\}[\s\S]*?\/>/)?.[0] ?? '';

  assert.ok(roleHandler, 'role update handler must remain discoverable');
  assert.match(roleHandler, /setBusy\(true\)/, 'role updates must lock shared mutation controls while IPC is pending');
  assert.match(roleHandler, /finally\s*\{\s*setBusy\(false\);\s*\}/, 'role updates must release the shared lock after success or failure');
  assert.match(roleSelect, /disabled=\{busy\}/, 'the role selector must be disabled while a role update is pending');
  assert.match(view, /onClick=\{\(\) => void load\(\)\} disabled=\{loading \|\| busy\}/, 'refresh must not race a pending role or quota mutation');
});
