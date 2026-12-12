import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ComputersView.tsx', import.meta.url),
  'utf8',
);

test('ComputersView ignores stale queue poll successes', () => {
  assert.match(source, /const queueRequestGeneration = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+queueRequestGeneration\.current/);
  assert.match(
    source,
    /const data = await callOpenBot<ComputerQueueView>\('computers:queue', 'getComputerQueue'\);\s*if \(requestId !== queueRequestGeneration\.current\) return;\s*if \(data\) setQueue/,
  );
});

test('ComputersView ignores stale queue poll failures', () => {
  assert.match(
    source,
    /catch \(err\) \{\s*if \(requestId !== queueRequestGeneration\.current\) return;\s*setActionError/,
  );
});

test('ComputersView invalidates queue poll responses when the live-polling effect is cleaned up', () => {
  assert.match(
    source,
    /return \(\) => \{\s*queueRequestGeneration\.current \+= 1;\s*clearInterval\(listTimer\);\s*clearInterval\(probeTimer\);/,
  );
});
