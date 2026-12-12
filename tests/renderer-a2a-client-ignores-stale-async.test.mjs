import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/A2aClientView.tsx', import.meta.url),
  'utf8',
);

test('A2A trusted-agent reloads publish only the latest mounted response', () => {
  assert.match(source, /const loadRequestGeneration = useRef\(0\)/);
  assert.match(source, /mountedRef\.current = true;\s*void load\(\);\s*return \(\) => \{\s*mountedRef\.current = false;\s*loadRequestGeneration\.current \+= 1;/);
  assert.match(source, /if \(!mountedRef\.current\) return;\s*const requestId = \+\+loadRequestGeneration\.current;/);
  assert.match(source, /const loadedAgents = await window\.openBot\.listTrustedA2aAgents\(\);\s*if \(!mountedRef\.current \|\| requestId !== loadRequestGeneration\.current\) return;\s*setAgents\(loadedAgents\)/);
  assert.match(source, /if \(mountedRef\.current && requestId === loadRequestGeneration\.current\) setLoading\(false\)/);
});

test('A2A trust, remove, send and verify ignore IPC completions after unmount', () => {
  assert.match(source, /const added = await window\.openBot\.addTrustedA2aAgent[\s\S]*?if \(!mountedRef\.current\) return;\s*setAgents/);
  assert.match(source, /const remainingAgents = await window\.openBot\.removeTrustedA2aAgent[\s\S]*?if \(!mountedRef\.current\) return;\s*setAgents/);
  assert.match(source, /const sentResult = await window\.openBot\.sendToTrustedA2aAgent[\s\S]*?if \(!mountedRef\.current\) return;\s*setResult/);
  assert.match(source, /const checked = await window\.openBot\.verifyA2aCard[\s\S]*?if \(!mountedRef\.current\) return;\s*setVerifyResults/);
  assert.match(source, /if \(mountedRef\.current\) setTrusting\(false\)/);
  assert.match(source, /if \(mountedRef\.current\) setSending\(false\)/);
  assert.match(source, /if \(mountedRef\.current\) setVerifyingUrl\(null\)/);
});


test('A2A trust and remove mutations supersede older list reads and settle loading', () => {
  assert.match(
    source,
    /const added = await window\.openBot\.addTrustedA2aAgent[\s\S]*?if \(!mountedRef\.current\) return;\s*\/\/ A successful mutation supersedes any list read started earlier\.\s*loadRequestGeneration\.current \+= 1;\s*setLoading\(false\);\s*setAgents/,
  );
  assert.match(
    source,
    /const remainingAgents = await window\.openBot\.removeTrustedA2aAgent[\s\S]*?if \(!mountedRef\.current\) return;\s*\/\/ Do not let an older list read restore the removed agent\.\s*loadRequestGeneration\.current \+= 1;\s*setLoading\(false\);\s*setAgents/,
  );
});

test('A2A test replies stay bound to the selected agent and stale sends cannot publish', () => {
  assert.match(source, /const selectedUrlRef = useRef<string \\| null>\\(null\\)/);
  assert.match(source, /const sendRequestGeneration = useRef\\(0\\)/);
  assert.match(source, /const sendInFlight = useRef\\(false\\)/);
  assert.match(source, /const selectAgent = \\(baseUrl: string\\) => \\{[\\s\\S]*sendRequestGeneration\\.current \\+= 1;[\\s\\S]*selectedUrlRef\\.current = baseUrl;[\\s\\S]*setSending\\(false\\);[\\s\\S]*setResult\\(null\\)/);
  assert.match(source, /const targetUrl = selectedUrlRef\\.current;[\\s\\S]*const requestId = \\+\\+sendRequestGeneration\\.current;[\\s\\S]*await window\\.openBot\\.sendToTrustedA2aAgent\\(targetUrl, requestMessage\\);[\\s\\S]*requestId !== sendRequestGeneration\\.current[\\s\\S]*selectedUrlRef\\.current !== targetUrl/);
  assert.match(source, /mountedRef\\.current = false;[\\s\\S]*sendRequestGeneration\\.current \\+= 1;[\\s\\S]*sendInFlight\\.current = false;/);
});
