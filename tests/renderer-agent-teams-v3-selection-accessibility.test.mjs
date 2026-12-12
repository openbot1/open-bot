import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentTeamsV3View.tsx', import.meta.url),
  'utf8',
);

test('Agent Teams v3 exposes its team selector as a named group of toggle buttons', () => {
  assert.match(
    source,
    /<div role="group" aria-label=\{t\('teamsV3\.title'\)\} data-testid="agent-teams-v3-selector">/,
    'team choices are grouped and have an accessible label',
  );
  assert.match(
    source,
    /aria-pressed=\{d\.teamId === selectedId\}/,
    'the currently selected team is announced as pressed',
  );
  assert.match(
    source,
    /data-testid=\{\x60agent-teams-v3-team-\$\{d\.teamId\}\x60\}/,
    'each team choice has a stable test hook',
  );
  assert.match(
    source,
    /onClick=\{\(\) => setSelectedId\(d\.teamId\)\}/,
    'the existing team selection action is preserved',
  );

  const selectorStart = source.indexOf('data-testid="agent-teams-v3-selector"');
  const selectorEnd = source.indexOf('</div>', selectorStart);
  assert.ok(selectorStart >= 0 && selectorEnd > selectorStart, 'selector container is complete');
  const selector = source.slice(selectorStart, selectorEnd);
  assert.doesNotMatch(selector, /disabled=\{d\.teamId === selectedId\}/, 'selected team remains focusable');
  assert.match(selector, /type="button"/, 'team choices do not submit an enclosing form');
});
