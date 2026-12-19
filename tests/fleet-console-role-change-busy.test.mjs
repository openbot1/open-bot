import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Fleet Console serializes reads and writes with synchronous ref-backed locks', () => {
  const view = read('apps/desktop/src/renderer/components/FleetConsoleView.tsx');

  assert.match(view, /const mutationLockRef = useRef\(false\)/, 'mutations must have a synchronous lock');
  assert.match(view, /const loadInFlightRef = useRef\(false\)/, 'loads must have a synchronous in-flight guard');

  const load = view.match(/const load = useCallback\(async \(allowDuringMutation = false\) => \{[\s\S]*?\n  \}, \[t\]\);/)?.[0] ?? '';
  assert.ok(load, 'the Fleet Console loader must remain discoverable');
  assert.match(
    load,
    /if \(loadInFlightRef\.current \|\| \(mutationLockRef\.current && !allowDuringMutation\)\) return;/,
    'manual refresh must refuse while a mutation is pending, and duplicate loads must be ignored',
  );
  assert.match(load, /loadInFlightRef\.current = true;/, 'load must acquire its ref before starting IPC');
  assert.match(
    load,
    /finally \{\s*loadInFlightRef\.current = false;\s*setLoading\(false\);\s*\}/,
    'load must always release its in-flight ref',
  );

  assert.match(
    view,
    /function beginMutation\(\): boolean \{\s*if \(mutationLockRef\.current \|\| loadInFlightRef\.current\) return false;\s*mutationLockRef\.current = true;\s*setBusy\(true\);\s*return true;/,
    'mutation admission must refuse while another mutation or refresh is in flight',
  );
  assert.match(
    view,
    /function endMutation\(\): void \{\s*mutationLockRef\.current = false;\s*setBusy\(false\);\s*\}/,
    'mutation release must clear the ref and re-enable controls',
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
    ['handleRemoveQuota', 'botName'],
  ];

  for (const [name, next] of mutations) {
    const source = handler(name, next);
    assert.ok(source, `${name} must remain discoverable`);
    const acquireAt = source.indexOf('beginMutation()');
    const ipcAt = source.indexOf('await callOpenBot');
    assert.ok(acquireAt >= 0 && (ipcAt < 0 || acquireAt < ipcAt), `${name} must acquire before awaiting IPC`);
    assert.match(source, /finally\s*\{\s*endMutation\(\);\s*\}/, `${name} must release on success and failure`);
  }

  const saveQuota = handler('handleSaveQuota', 'handleRemoveQuota');
  const removeQuota = handler('handleRemoveQuota', 'botName');
  assert.match(saveQuota, /await load\(true\)/, 'quota save must hold the mutation lock through its post-save reload');
  assert.match(removeQuota, /await load\(true\)/, 'quota removal must hold the mutation lock through its post-remove reload');

  const roleSelect = view.match(/<select\s+value=\{user\.role\}[\s\S]*?\/>/)?.[0] ?? '';
  assert.match(roleSelect, /disabled=\{busy\}/, 'the role selector must be disabled while a mutation is pending');
  const quotaSelect = view.match(/<select value=\{selectedQuotaBotId\}[\s\S]*?\/>/)?.[0] ?? '';
  assert.match(quotaSelect, /disabled=\{busy\}/, 'the quota target must not change during a mutation');
  const quotaEnabled = view.match(/<input type="checkbox" checked=\{quotaEnabled\}[\s\S]*?\/>/)?.[0] ?? '';
  assert.match(quotaEnabled, /disabled=\{busy\}/, 'the quota enabled flag must not change during a mutation');
  assert.match(view, /onClick=\{onBack\} disabled=\{busy\}/, 'Back must not unmount the view during a pending mutation');
  assert.match(view, /onClick=\{\(\) => void setConfirmRemoveUserId\(null\)\} disabled=\{busy\}/, 'the removal confirmation cannot be dismissed mid-request');
  assert.match(view, /onClick=\{\(\) => void load\(\)\} disabled=\{loading \|\| busy\}/, 'Refresh must remain disabled while loading or mutating');
});
