import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Agent Teams v1 and v2 expose a responsive two-pane workbench with explicit team selection', () => {
  const v1 = read('apps/desktop/src/renderer/components/AgentTeamsView.tsx');
  const v2 = read('apps/desktop/src/renderer/components/AgentTeamsV2View.tsx');
  const styles = read('apps/desktop/src/renderer/styles.css');
  const workspaceStyles = styles.slice(styles.lastIndexOf('/* Agent Teams v1/v2 — consistent desktop workbench'));

  for (const source of [v1, v2]) {
    assert.ok(source.includes('className="agent-teams-workspace'));
    assert.ok(source.includes('className="agent-teams-header"'));
    assert.ok(source.includes('className="agent-teams-content"'));
    assert.ok(source.includes('className="agent-teams-team-list"'));
    assert.ok(source.includes('className="agent-teams-team-button"'));
    assert.ok(source.includes('aria-pressed={selectedId ==='));
    assert.ok(source.includes('className="agent-teams-detail"'));
    assert.ok(source.includes('className="agent-teams-table-wrap"'));
    assert.ok(source.includes('role="region"'));
    assert.ok(source.includes('className="agent-teams-table"'));
    assert.ok(source.includes('className="agent-teams-data-list"'));
  }

  assert.ok(workspaceStyles.includes('grid-template-columns:minmax(232px,292px) minmax(0,1fr)'));
  assert.ok(workspaceStyles.includes('.agent-teams-team-button[aria-pressed="true"]'));
  assert.ok(workspaceStyles.includes('overflow-x:auto'));
  assert.ok(workspaceStyles.includes('@media (max-width:980px)'));
  assert.ok(workspaceStyles.includes('@media (max-width:720px)'));
  assert.ok(workspaceStyles.includes('@media (prefers-reduced-motion:reduce)'));
  assert.ok(workspaceStyles.includes('@media (forced-colors:active)'));
});
