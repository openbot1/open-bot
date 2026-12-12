import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentTeamsV3View.tsx', import.meta.url),
  'utf8',
);
const css = readFileSync(
  new URL('../apps/desktop/src/renderer/styles.css', import.meta.url),
  'utf8',
);

test('Agent Teams v3 exposes its team selector as a named group of toggle buttons', () => {
  assert.ok(
    source.includes('<div className="agent-teams-v3-selector" role="group" aria-label={t(\'teamsV3.title\')} data-testid="agent-teams-v3-selector">'),
    'team choices are grouped and have an accessible label',
  );
  assert.ok(
    source.includes('aria-pressed={d.teamId === selectedId}'),
    'the currently selected team is announced as pressed',
  );
  assert.ok(
    source.includes('data-testid={`agent-teams-v3-team-${d.teamId}`}'),
    'each team choice has a stable test hook',
  );
  assert.ok(
    source.includes('onClick={() => setSelectedId(d.teamId)}'),
    'the existing team selection action is preserved',
  );
  assert.ok(
    source.includes('className="btn secondary agent-teams-v3-team"'),
    'team choices use the visible button treatment',
  );

  const selectorStart = source.indexOf('data-testid="agent-teams-v3-selector"');
  const selectorEnd = source.indexOf('</div>', selectorStart);
  assert.ok(selectorStart >= 0 && selectorEnd > selectorStart, 'selector container is complete');
  const selector = source.slice(selectorStart, selectorEnd);
  assert.doesNotMatch(selector, /disabled=/, 'selected team remains focusable');
  assert.ok(selector.includes('type="button"'), 'team choices do not submit an enclosing form');
});

test('Agent Teams v3 selection and keyboard focus remain visibly distinct', () => {
  assert.match(
    css,
    /\.agent-teams-v3-team\[aria-pressed="true"\]\s*\{[^}]*border-color:\s*var\(--accent\);[^}]*background:\s*var\(--bubble-bot\);/,
    'selected team has a visible theme-aware treatment',
  );
  assert.match(
    css,
    /\.agent-teams-v3-team:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\);[^}]*outline-offset:\s*2px;/,
    'keyboard focus remains visible on a team choice',
  );
});
