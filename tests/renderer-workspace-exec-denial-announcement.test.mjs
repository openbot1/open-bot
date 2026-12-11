import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const component = readFileSync(
  path.join(repoRoot, 'apps/desktop/src/renderer/components/WorkspacePanel.tsx'),
  'utf8',
);

test('WorkspacePanel announces execution-denial feedback as an atomic alert', () => {
  assert.match(
    component,
    /\{lastError\s*\?\s*\(\s*<p\s+role="alert"\s+aria-atomic="true"\s+data-testid="workspace-exec-error">/,
  );
  assert.match(
    component,
    /t\('workspace\.execDenied',\s*\{\s*reason:\s*lastError\s*\}\)/,
  );
});

test('WorkspacePanel keeps existing workspace creation and snapshot controls', () => {
  assert.match(component, /onCreate\?\.\('local'\)/);
  assert.match(component, /onCreate\?\.\('container'\)/);
  assert.match(component, /onSnapshot\?\.\(ws\.id\)/);
  assert.match(component, /onRestore\?\.\(ws\.id\)/);
});
