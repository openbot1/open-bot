import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/CheckpointPanel.tsx'),
  'utf8',
);

test('checkpoint load and replay errors are exposed as atomic alerts', () => {
  assert.match(
    VIEW,
    /\{error && <p className="error" role="alert" aria-atomic="true">\{error\}<\/p>\}/,
  );
  assert.match(VIEW, /setError\(e instanceof Error \? e\.message : t\('checkpoint\.loadError'\)\)/);
  assert.match(VIEW, /setError\(e instanceof Error \? e\.message : t\('checkpoint\.replayError'\)\)/);
});

test('checkpoint loading, refresh, replay and retry handlers remain in place', () => {
  assert.match(VIEW, /window\.openBot\.listBotCheckpoints\(botId\)/);
  assert.match(VIEW, /window\.openBot\.replayRun\(botId, runId, stepIndex\)/);
  assert.match(VIEW, /onClick=\{\(\) => void load\(\)\}/);
  assert.match(VIEW, /onClick=\{\(\) => void replay\(run\.runId, cp\.stepIndex\)\}/);
  assert.match(VIEW, /disabled=\{loading\}/);
  assert.match(VIEW, /disabled=\{replaying !== ''\}/);
});
