/**
 * Workspace manager async lifecycle guard (v1.15 follow-up).
 *
 * Protects the renderer from out-of-order list/snapshot reads and from
 * publishing a request after the Workspaces view has been left.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');

test('workspace reads publish only for the latest request', () => {
  const app = read('apps/desktop/src/renderer/App.tsx');
  assert.match(app, /const workspaceLoadRequestRef = useRef\(0\)/);
  assert.match(app, /const requestId = \+\+workspaceLoadRequestRef\.current/);
  assert.match(app, /if \(requestId !== workspaceLoadRequestRef\.current\) return;/);
  assert.match(app, /if \(requestId === workspaceLoadRequestRef\.current\) setWorkspaceLoading\(false\)/);
});

test('leaving the Workspaces view invalidates pending reads', () => {
  const app = read('apps/desktop/src/renderer/App.tsx');
  assert.match(app, /if \(view !== 'workspaces'\)[\s\S]*?workspaceLoadRequestRef\.current \+= 1/);
  assert.match(app, /return \(\) => \{\s*workspaceLoadRequestRef\.current \+= 1;\s*\};/);
});

 
test('stale snapshot-list failures cannot publish errors or loading state after a newer request', () => {
  const app = read('apps/desktop/src/renderer/App.tsx');
  assert.match(app, /let snapshotLoadFailed = false/);
  assert.match(app, /catch \{\s*snapshotLoadFailed = true;\s*return \[workspace\.id, \[\]\] as const;/);
  assert.match(app, /if \(requestId !== workspaceLoadRequestRef\.current\) return;\s*setWorkspaceSnapshots/);
  assert.match(app, /if \(snapshotLoadFailed\) setWorkspaceError\(t\('workspace\.snapshotLoadFailed'\)\)/);
  assert.match(app, /if \(requestId !== workspaceLoadRequestRef\.current\) return;\s*setWorkspaceError/);
  assert.match(app, /if \(requestId === workspaceLoadRequestRef\.current\) setWorkspaceLoading\(false\)/);
});
