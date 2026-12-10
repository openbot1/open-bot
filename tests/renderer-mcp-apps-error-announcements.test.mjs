import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/McpAppsView.tsx'),
  'utf8',
);

test('MCP Apps failures are announced through one atomic alert', () => {
  assert.match(
    VIEW,
    /\{error !== '' && <p className="error" role="alert" aria-atomic="true" data-testid="mcp-apps-view-error">\{error\}<\/p>\}/,
  );
  assert.match(VIEW, /setError\(t\('mcpApps\.openFailed'/);
  assert.match(VIEW, /setError\(t\('mcpApps\.closeFailed'/);
});

test('MCP Apps keeps its existing refresh, open, selection, and close actions', () => {
  assert.match(VIEW, /onClick=\{\(\) => void refresh\(\)\} disabled=\{loading\}/);
  assert.match(VIEW, /onClick=\{\(\) => void openSample\(\)\} disabled=\{busy\}/);
  assert.match(VIEW, /onClick=\{\(\) => setSelectedId\(app\.id\)\}/);
  assert.match(VIEW, /onClick=\{\(\) => void closeApp\(app\.id\)\} disabled=\{busy\}/);
  assert.match(VIEW, /await window\.openBot\.openMcpApp\(/);
  assert.match(VIEW, /await window\.openBot\.closeMcpApp\(id\)/);
});
