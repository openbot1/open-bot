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

const toolEventBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/toolEventRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const toolEventUrl = `data:text/javascript;base64,${Buffer.from(toolEventBuild.outputFiles[0].contents).toString('base64')}`;
const { REDACTED_TOOL_EVENT_VALUE, redactToolEventValue } = await import(toolEventUrl);

const readComponent = (name) => readFileSync(
  new URL('../apps/desktop/src/renderer/components/' + name, import.meta.url),
  'utf8',
);
const botForm = readComponent('BotForm.tsx');
const tools = readComponent('ToolsView.tsx');
const checkpoints = readComponent('CheckpointPanel.tsx');

test('BotForm and ToolsView use canonical agent-workflow redaction while CheckpointPanel uses tool-event redaction', () => {
  assert.ok(botForm.includes("import { redactAgentWorkflowError } from './agentWorkflowErrorRedaction';"));
  assert.equal(
    (botForm.match(/setError\\(redactAgentWorkflowError\\(e, t\\('botForm\\.saveError'\\)\\)\\);/g) ?? []).length,
    1,
  );
  assert.ok(tools.includes("import { redactAgentWorkflowError } from './agentWorkflowErrorRedaction';"));
  assert.equal((tools.match(/setError\\(redactAgentWorkflowError\\(e, t\\('/g) ?? []).length, 2);
  assert.equal((tools.match(/setSkillsError\\(redactAgentWorkflowError\\(e, t\\('/g) ?? []).length, 2);

  assert.ok(checkpoints.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal((checkpoints.match(/setError\\(String\\(redactToolEventValue\\(/g) ?? []).length, 2);
  assert.doesNotMatch(checkpoints, /setError\\(e instanceof Error\\s*\\?\\s*e\\.message/);
  for (const [name, source] of [['BotForm', botForm], ['ToolsView', tools], ['CheckpointPanel', checkpoints]]) {
    assert.doesNotMatch(source, /window\\.openBot\\.[^\\n]*redact(?:AgentWorkflowError|ToolEventValue)/, name + ' must keep host inputs unchanged');
  }
});

test('agent workflow errors are assertive alerts and CheckpointPanel keeps alert semantics', () => {
  const expected = [[botForm, 1, 'BotForm'], [tools, 2, 'ToolsView']];
  for (const [source, count, name] of expected) {
    const alerts = source.match(/className="error"[^>]*role="alert"[^>]*aria-live="assertive"[^>]*aria-atomic="true"/g) ?? [];
    assert.equal(alerts.length, count, name);
  }
  assert.equal(
    (checkpoints.match(/className="error" role="alert" aria-atomic="true"/g) ?? []).length,
    1,
    'CheckpointPanel uses the role=alert implicit assertive announcement without duplicating aria-live',
  );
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

test('CheckpointPanel redacts credential-shaped errors but preserves ordinary diagnostics', () => {
  const secrets = [
    'Checkpoint load failed: Bearer INLINE_CHECKPOINT_TOKEN',
    'Replay failed api_key=INLINE_CHECKPOINT_KEY',
    'https://user:INLINE_CHECKPOINT_PASSWORD@checkpoint.example/replay',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_CHECKPOINT_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const secret of secrets) {
    assert.equal(redactToolEventValue(secret), REDACTED_TOOL_EVENT_VALUE, secret);
  }
  const ordinary = 'The checkpoint could not be loaded. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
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
