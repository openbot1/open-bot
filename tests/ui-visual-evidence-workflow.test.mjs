import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/ui-onboarding-visual-evidence.yml', import.meta.url), 'utf8');

test('UI screenshot evidence workflow is read-only and uses immutable action pins', () => {
  assert.ok(workflow.includes('permissions:\n  contents: read'));
  assert.ok(workflow.includes('persist-credentials: false'));
  assert.ok(workflow.includes('actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803'));
  assert.ok(workflow.includes('actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38'));
  assert.ok(workflow.includes('actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'));
  assert.ok(workflow.includes('npm run build'));
  assert.ok(workflow.includes('xvfb-run -a node --test tests/onboarding-professional-first-run.test.mjs tests/skills-view-v066b-smoke.test.mjs'));
  assert.ok(workflow.includes('artifacts/ui-acceptance/*.png'));
  assert.ok(workflow.includes('retention-days: 14'));
  assert.ok(workflow.includes('if-no-files-found: error'), 'missing visual evidence must fail the workflow');
  const pullRequestSection = workflow.split(/\n  pull_request:\n/)[1]?.split(/\n  push:\n/)[0] ?? '';
  assert.ok(pullRequestSection.includes('apps/desktop/src/renderer/App.tsx'), 'renderer shell/sidebar changes must trigger PR visual evidence');
  assert.ok(workflow.includes('apps/desktop/src/renderer/styles.css'), 'global responsive CSS changes must trigger visual evidence');
  assert.ok(workflow.includes('tests/responsive-v079.test.mjs'), 'responsive contract changes must trigger visual evidence');
  assert.ok(workflow.includes('Verify the complete visual evidence matrix'));
  for (const image of ['onboarding-1280.png', 'onboarding-960.png', 'onboarding-800.png', 'onboarding-390.png', 'onboarding-390-actions.png', 'skills-list.png', 'skills-code-review-detail.png']) {
    assert.ok(workflow.includes(image), `visual evidence matrix must require ${image}`);
  }
  const pushSection = workflow.split(/\n  push:\n/)[1]?.split(/\n\npermissions:/)[0] ?? '';
  assert.ok(pushSection.includes('      - main'), 'push validation is retained for main');
  assert.ok(pushSection.includes('apps/desktop/src/renderer/App.tsx'), 'main renderer shell/sidebar changes must capture visual evidence');
  assert.ok(pushSection.includes('apps/desktop/src/renderer/styles.css'), 'main pushes that change global responsive CSS must capture visual evidence');
  assert.ok(pushSection.includes('tests/responsive-v079.test.mjs'), 'main pushes that change responsive contracts must capture visual evidence');
  assert.equal(pushSection.includes('ui/onboarding-professional-first-run-20261219'), false, 'PR branches must not start a duplicate push capture alongside pull_request');
});

test('UI screenshot workflow does not sign, release, publish, or request repository write access', () => {
  for (const forbidden of ['contents: write', 'secrets.', 'CSC_LINK', 'notarize', 'gh release', 'npm publish']) {
    assert.equal(workflow.includes(forbidden), false, `visual evidence workflow must not contain ${forbidden}`);
  }
  assert.ok(workflow.includes('if: always()'), 'screenshots are retained even when the UI test fails');
});
