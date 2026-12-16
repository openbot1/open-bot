import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const panel = readFileSync(
  new URL('../apps/desktop/src/renderer/components/WorkspacePanel.tsx', import.meta.url),
  'utf8',
);
const app = readFileSync(
  new URL('../apps/desktop/src/renderer/App.tsx', import.meta.url),
  'utf8',
);

test('workspace create preserves the submitted name on failure', () => {
  assert.match(panel, /onCreate: \(backend: 'local' \| 'container', name: string\) => Promise<boolean>/);
  assert.match(panel, /const created = await onCreate\(backend, submittedName\)/);
  assert.match(panel, /const editGeneration = nameEditGenerationRef.current/);
  assert.match(panel, /if \(created && nameEditGenerationRef.current === editGeneration\) \{\s*setName\(''\)/);
  assert.match(panel, /nameEditGenerationRef.current \+= 1/);
  assert.doesNotMatch(panel, /onClick=\{\(\) => \{ onCreate\('(local|container)', name\); setName\(''\); \}\}/);
  const handlerStart = app.indexOf('const handleWorkspaceCreate = async');
  const handlerEnd = app.indexOf('\n  const handleWorkspaceSnapshot', handlerStart);
  const handler = app.slice(handlerStart, handlerEnd);
  assert.match(handler, /await window\.openBot\.createWorkspace/);
  assert.match(handler, /return true;/);
  assert.match(handler, /catch \(error\)[\s\S]*?return false;/);
  assert.match(app, /onCreate=\{\(backend, name\) => handleWorkspaceCreate\(backend, name\)\}/);
});

test('any name edit made while IPC is pending is preserved, even when it repeats the submitted text', () => {
  assert.match(panel, /const submittedName = name/);
  assert.match(panel, /const editGeneration = nameEditGenerationRef.current/);
  assert.match(panel, /if \(created && nameEditGenerationRef.current === editGeneration\)/);
  assert.match(panel, /nameEditGenerationRef.current \+= 1/);
});
