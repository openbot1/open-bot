import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/agentWorkflowErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const {
  REDACTED_DISPLAY_VALUE,
  redactDisplayValue,
  redactAgentWorkflowError,
} = await import(helperUrl);

const readComponent = (name) => readFileSync(
  new URL('../apps/desktop/src/renderer/components/' + name, import.meta.url),
  'utf8',
);
const botForm = readComponent('BotForm.tsx');
const tools = readComponent('ToolsView.tsx');
const checkpoints = readComponent('CheckpointPanel.tsx');

test('BotForm, ToolsView and CheckpointPanel route all 7 exception displays through canonical redaction', () => {
  assert.ok(botForm.includes("import { redactAgentWorkflowError } from './agentWorkflowErrorRedaction';"));
  assert.equal(
    (botForm.match(/setError\(redactAgentWorkflowError\(e, t\('botForm\.saveError'\)\)\);/g) ?? []).length,
    1,
  );
  assert.ok(tools.includes("import { redactAgentWorkflowError } from './agentWorkflowErrorRedaction';"));
  assert.equal((tools.match(/setError\(redactAgentWorkflowError\(e, t\('/g) ?? []).length, 2);
  assert.equal((tools.match(/setSkillsError\(redactAgentWorkflowError\(e, t\('/g) ?? []).length, 2);
  assert.ok(checkpoints.includes("import { redactAgentWorkflowError } from './agentWorkflowErrorRedaction';"));
  assert.equal((checkpoints.match(/setError\(redactAgentWorkflowError\(e, t\('/g) ?? []).length, 2);
  for (const [name, source] of [['BotForm', botForm], ['ToolsView', tools], ['CheckpointPanel', checkpoints]]) {
    assert.doesNotMatch(source, /(?:setError|setSkillsError)\(e instanceof Error\s*\?\s*e\.message/, name + ' cannot display raw Error.message');
    assert.doesNotMatch(source, /window\.openBot\.[^\n]*redactAgentWorkflowError/, name + ' must keep host inputs unchanged');
  }
});

test('all agent workflow error surfaces are atomic assertive alerts', () => {
  const expected = [[botForm, 1, 'BotForm'], [tools, 2, 'ToolsView'], [checkpoints, 1, 'CheckpointPanel']];
  for (const [source, count, name] of expected) {
    const alerts = source.match(/className="error"[^>]*role="alert"[^>]*aria-live="assertive"[^>]*aria-atomic="true"/g) ?? [];
    assert.equal(alerts.length, count, name);
  }
});

test('agent workflow redaction masks credentials and keeps useful ordinary diagnostics', () => {
  const fixtures = [
    'Bot save failed: api_key=INLINE_BOT_PROVIDER_KEY',
    'Tool inventory failed: Bearer INLINE_TOOL_TOKEN',
    'Checkpoint replay failed: https://user:INLINE_CHECKPOINT_PASSWORD@example.test/replay',
    'Skills update failed: authorization: Basic INLINE_SKILLS_AUTH',
    'Tool provider failed: session_id=INLINE_TOOL_SESSION',
    'Model service failed: ghp_0123456789abcdefghijkl',
  ];
  for (const message of fixtures) {
    assert.equal(redactAgentWorkflowError(new Error(message), 'Operation failed.'), REDACTED_DISPLAY_VALUE, message);
  }
  for (const message of [
    'The selected model is unavailable.',
    'Tool permissions could not be loaded.',
    'Checkpoint does not exist.',
    'auth: required',
    'Basic authentication failed',
  ]) {
    assert.equal(redactAgentWorkflowError(new Error(message), 'Operation failed.'), message);
  }
});

test('unknown and empty exceptions use localized fallbacks and do not mutate source data', () => {
  const fallback = 'Unable to save this agent.';
  assert.equal(redactAgentWorkflowError({ message: 'api_key=INLINE_UNKNOWN' }, fallback), fallback);
  assert.equal(redactAgentWorkflowError('Bearer INLINE_THROWN_STRING', fallback), fallback);
  assert.equal(redactAgentWorkflowError(null, fallback), fallback);
  assert.equal(redactAgentWorkflowError(new Error(''), fallback), fallback);

  const source = { name: 'Local agent', api_key: 'INLINE_SOURCE_API_KEY' };
  const display = redactDisplayValue(source);
  assert.deepEqual(display, { name: 'Local agent', api_key: REDACTED_DISPLAY_VALUE });
  assert.equal(source.api_key, 'INLINE_SOURCE_API_KEY');
});
