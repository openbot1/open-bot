import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENT = readFileSync(
  join(ROOT, 'apps/desktop/src/renderer/components/PlanView.tsx'),
  'utf8',
);
const STYLES = readFileSync(
  join(ROOT, 'apps/desktop/src/renderer/components/PlanView.css'),
  'utf8',
);

test('Planner progressbar has a stable accessible name from its visible localized summary', () => {
  assert.match(
    COMPONENT,
    /role="progressbar"[\s\S]*?aria-labelledby="plan-progress-summary"[\s\S]*?aria-valuenow=\{progress\.percent\}/,
  );
  assert.match(COMPONENT, /<p id="plan-progress-summary" style=\{\{ fontSize: 13, color: 'var\(--text-dim\)' \}\}>/);
});

test('Planner workspace retains the main-branch responsive instrument-panel layout', () => {
  assert.match(COMPONENT, /className="main plan-workspace"/);
  assert.match(COMPONENT, /className="plan-workspace__create-grid"/);
  assert.match(COMPONENT, /className="plan-workspace__list-section"/);
  assert.match(COMPONENT, /className="plan-workspace__detail"/);
  assert.match(STYLES, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,1fr\)\)/);
  assert.match(STYLES, /@media\s*\(max-width:900px\)/);
  assert.match(STYLES, /@media\s*\(max-width:600px\)/);
  assert.match(STYLES, /@media\s*\(forced-colors:active\)/);
  assert.match(STYLES, /:focus-visible/);
});

test('Planner keeps the existing create, dispatch, recovery and step actions', () => {
  for (const id of [
    'plan-create',
    'plan-create-run',
    'plan-create-template',
    'plan-attach-run',
    'plan-dispatch',
    'plan-stuck-banner',
    'plan-replan-approve',
    'plan-replan-reject',
    'plan-step-assign',
    'plan-add-step',
  ]) {
    assert.ok(COMPONENT.includes('data-testid="' + id + '"'), 'missing existing interaction: ' + id);
  }
});
