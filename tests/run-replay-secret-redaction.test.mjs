import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/RunReplayView.tsx', import.meta.url),
  'utf8',
);
const helperSource = readFileSync(
  new URL('../apps/desktop/src/renderer/components/runReplayRedaction.ts', import.meta.url),
  'utf8',
);
const helperBundle = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/runReplayRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = 'data:text/javascript;base64,' + Buffer.from(helperBundle.outputFiles[0].contents).toString('base64');
const { redactRunReplayValue, REDACTED_RUN_REPLAY_VALUE } = await import(helperUrl);

test('Run Replay redacts structured credentials without mutating persisted event data', () => {
  const original = {
    Authorization: 'Bearer INLINE_BEARER_SECRET',
    nested: { apiKey: 'INLINE_API_KEY_SECRET', title: 'safe title' },
    command: 'curl --header "api_key=INLINE_COMMAND_SECRET"',
    inputTokens: 123,
  };
  const redacted = redactRunReplayValue(original);
  assert.deepEqual(redacted, {
    Authorization: REDACTED_RUN_REPLAY_VALUE,
    nested: { apiKey: REDACTED_RUN_REPLAY_VALUE, title: 'safe title' },
    command: REDACTED_RUN_REPLAY_VALUE,
    inputTokens: 123,
  });
  assert.equal(original.Authorization, 'Bearer INLINE_BEARER_SECRET');
});

test('Run Replay redacts provider tokens, JWTs, URL credentials and private keys in free text', () => {
  const values = [
    'token ghp_123456789012345678901234567890123456',
    'jwt=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzZWNyZXQifQ.signature-material-123456',
    'https://alice:URL_PASSWORD_SECRET@mcp.example/resource',
    '-----BEGIN PRIVATE KEY-----\nPRIVATE_MATERIAL\n-----END PRIVATE KEY-----',
  ];
  for (const value of values) assert.equal(redactRunReplayValue(value), REDACTED_RUN_REPLAY_VALUE);
});

test('Run Replay keeps ordinary display text and token counters intact', () => {
  assert.equal(redactRunReplayValue('All run checks passed.'), 'All run checks passed.');
  assert.deepEqual(redactRunReplayValue({ inputTokens: 123, outputTokens: 456 }), { inputTokens: 123, outputTokens: 456 });
});

test('Run Replay applies display redaction to summaries, errors, replay text and expanded payloads', () => {
  assert.ok(source.includes("import { redactRunReplayValue } from './runReplayRedaction';"));
  assert.ok(source.includes('function safeDisplayString(value: unknown): string'));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['text']), 300)"));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['outputPreview']), 200)"));
  assert.ok(source.includes("truncateDisplay(safeDisplayString(p['firstError']), 300)"));
  assert.ok(source.includes("JSON.stringify(safeDisplayPayload(event.payload), null, 2)"));
  assert.ok(source.includes('HIDDEN_RUN_IDENTIFIER_KEYS'));
  assert.ok(source.includes("safeDisplayString(replay.prompt)"));
  assert.equal((source.match(/setError\(String\(redactRunReplayValue\(e instanceof Error/g) ?? []).length, 5);
});

test('redaction helper retains bounded recursion and array output', () => {
  assert.ok(helperSource.includes('const ARRAY_LIMIT = 50;'));
  assert.ok(helperSource.includes('const DEPTH_LIMIT = 4;'));
});
