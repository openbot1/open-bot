import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ComputerStatusPanel.tsx', import.meta.url),
  'utf8',
);

test('computer status publishes only the newest IPC response', () => {
  assert.match(source, /const requestGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+requestGeneration\.current/);
  assert.match(
    source,
    /const res = await window\.openBot\.getComputerStatus\(\{ botId, workspaceDir \}\);\s*if \(requestId !== requestGeneration\.current\) return;\s*setStatus\(res\)/,
  );
});

test('stale computer status failures and completion cannot overwrite the current request', () => {
  assert.match(
    source,
    /catch \{\s*if \(requestId !== requestGeneration\.current\) return;\s*setStatus\(null\)/,
  );
  assert.match(
    source,
    /finally \{\s*if \(requestId === requestGeneration\.current\) setLoading\(false\);\s*\}/,
  );
});

test('bot/workspace changes and unmount invalidate outstanding status reads', () => {
  assert.match(
    source,
    /return \(\) => \{\s*\/\/ Invalidate work from the old bot\/workspace and on unmount\.\s*requestGeneration\.current \+= 1;\s*\};[\s\S]*\}, \[botId, workspaceDir\]\);/,
  );
});
