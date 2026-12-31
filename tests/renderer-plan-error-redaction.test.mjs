import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/planErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const { REDACTED_DISPLAY_VALUE, redactPlanErrorMessage, redactPlanErrorText } = await import(helperUrl);

test('Planner exception messages mask credential-bearing diagnostics but preserve ordinary failures', () => {
  const fixtures = [
    'Plan request failed: api_key=INLINE_PLANNER_KEY',
    'Coordinator rejected request: Bearer INLINE_PLANNER_TOKEN',
    'Plan template load failed: https://user:INLINE_PLANNER_PASSWORD@example.test/templates',
    'Run plan failed: authorization: Basic INLINE_PLANNER_BASIC',
    'Plan execution failed: ghp_0123456789abcdefghijkl',
  ];
  for (const message of fixtures) {
    assert.equal(redactPlanErrorMessage(new Error(message), 'Planner operation failed.'), REDACTED_DISPLAY_VALUE);
  }
  for (const message of [
    'Plan title must not be empty.',
    'The plan is currently running.',
    'Unknown step: step-123.',
    'A coordinator plan cannot be dispatched manually.',
  ]) {
    assert.equal(redactPlanErrorMessage(new Error(message), 'Planner operation failed.'), message);
  }
});

test('unknown and empty exceptions keep the component-localized fallback', () => {
  const fallback = 'Planner operation failed.';
  assert.equal(redactPlanErrorMessage({ message: 'api_key=INLINE_UNKNOWN' }, fallback), fallback);
  assert.equal(redactPlanErrorMessage('Bearer INLINE_THROWN_STRING', fallback), fallback);
  assert.equal(redactPlanErrorMessage(null, fallback), fallback);
  assert.equal(redactPlanErrorMessage(new Error(''), fallback), fallback);
  assert.equal(redactPlanErrorText('', fallback), fallback);
});

test('persisted step and stuck text is redacted without mutating the original plan data', () => {
  const storedStepError = 'step failed: api_key=INLINE_STORED_STEP_KEY';
  const storedStuckDetail = 'tool execution failed with Bearer INLINE_STORED_TOOL_TOKEN';
  const displayStepError = redactPlanErrorText(storedStepError, 'Step failed.');
  const displayStuckDetail = redactPlanErrorText(storedStuckDetail, 'Planner operation failed.');
  assert.equal(displayStepError, REDACTED_DISPLAY_VALUE);
  assert.equal(displayStuckDetail, REDACTED_DISPLAY_VALUE);
  assert.equal(storedStepError, 'step failed: api_key=INLINE_STORED_STEP_KEY');
  assert.equal(storedStuckDetail, 'tool execution failed with Bearer INLINE_STORED_TOOL_TOKEN');
  assert.equal(redactPlanErrorText('Plan step could not be assigned.', 'Step failed.'), 'Plan step could not be assigned.');
});
