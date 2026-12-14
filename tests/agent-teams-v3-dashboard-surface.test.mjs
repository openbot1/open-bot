import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentTeamsV3View.tsx', import.meta.url),
  'utf8',
);
const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentTeamsV3View.css', import.meta.url),
  'utf8',
);

test('Agent Teams v3 dashboard keeps the existing IPC data path and request lifecycle', () => {
  assert.ok(source.includes("'agent-teams-v3:dashboard'"));
  assert.ok(source.includes("'agentTeamsV3Dashboard'"));
  assert.ok(source.includes('requestGeneration.current'));
  assert.ok(source.includes('selected.cost.estimatedTokens'));
  assert.ok(source.includes('selected.backgroundSessions.map'));
});

test('Agent Teams v3 renders a responsive, sectioned coordination workspace', () => {
  for (const marker of [
    'className="main agent-teams-v3-view"',
    'className="agent-teams-v3-header"',
    'className="agent-teams-v3-detail"',
    'agent-teams-v3-panel agent-teams-v3-summary',
    'className="agent-teams-v3-teammate-list"',
    'className="agent-teams-v3-wave-list"',
    'className="agent-teams-v3-pane-grid"',
    'className="agent-teams-v3-activity-list"',
    'aria-pressed={d.teamId === selectedId}',
  ]) {
    assert.ok(source.includes(marker), `missing dashboard surface contract: ${marker}`);
  }
  assert.ok(source.includes('className="agent-teams-v3-pane-log"'));
  assert.ok(source.includes('aria-busy={loading}'));
});

test('Agent Teams v3 styling uses theme tokens and adapts to compact windows', () => {
  for (const token of ['var(--bg-panel)', 'var(--bg-chat)', 'var(--border)', 'var(--text-dim)']) {
    assert.ok(styles.includes(token), `missing theme token ${token}`);
  }
  assert.ok(styles.includes('@media (max-width: 900px)'));
  assert.ok(styles.includes('@media (max-width: 620px)'));
  assert.ok(styles.includes('@media (max-width: 390px)'));
  assert.ok(styles.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(styles.includes('@media (forced-colors: active)'));
  assert.ok(styles.includes('overflow-wrap: anywhere'));
});
