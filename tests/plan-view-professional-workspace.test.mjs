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

test('Planner renders separate authoring and execution regions', () => {
  assert.match(COMPONENT, /import ['"]\.\/PlanView\.css['"]/);
  assert.match(COMPONENT, /className="plan-workspace"/);
  assert.match(COMPONENT, /className="plan-sidebar"/);
  assert.match(COMPONENT, /className="plan-detail-shell"/);
  assert.match(COMPONENT, /className="plan-detail-card"/);
  assert.match(COMPONENT, /aria-pressed=\{selectedPlan\?\.id === plan\.id\}/);
});

test('Planner progress exposes its visible localized summary as its accessible name', () => {
  assert.match(
    COMPONENT,
    /role="progressbar"[\s\S]*?aria-labelledby="plan-progress-summary"[\s\S]*?aria-valuenow=\{progress\.percent\}/,
  );
  assert.match(COMPONENT, /id="plan-progress-summary" className="plan-progress-summary"/);
});

test('Planner workspace keeps existing create, dispatch, recovery and step actions', () => {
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

test('Planner layout collapses for tablet and phone widths and supports high contrast', () => {
  assert.match(STYLES, /grid-template-columns:\s*minmax\(260px,\s*340px\)\s+minmax\(0,\s*1fr\)/);
  assert.match(STYLES, /@media\s*\(max-width:\s*980px\)/);
  assert.match(STYLES, /@media\s*\(max-width:\s*640px\)/);
  assert.match(STYLES, /@media\s*\(forced-colors:\s*active\)/);
  assert.match(STYLES, /\.plan-view\s+:focus-visible/);
  assert.match(STYLES, /var\(--bg-panel\)/);
  assert.match(STYLES, /var\(--border\)/);
});
