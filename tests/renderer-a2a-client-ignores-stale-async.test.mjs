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


test('A2A trial message cannot change while its request is in flight', () => {
  const messageValue = source.indexOf('value={message}');
  const inputStart = source.lastIndexOf('<input', messageValue);
  const inputEnd = source.indexOf('/>', inputStart);
  assert.ok(messageValue > inputStart && inputEnd > messageValue);
  assert.ok(source.slice(inputStart, inputEnd).includes('disabled={sending}'));
});

test('A2A test replies stay bound to the selected agent and stale sends cannot publish', () => {
  assert.ok(source.includes('const selectedUrlRef = useRef<string | null>(null)'));
  assert.ok(source.includes('const sendRequestGeneration = useRef(0)'));
  assert.ok(source.includes('const sendInFlight = useRef(false)'));

  const selectionStart = source.indexOf('const selectAgent = (baseUrl: string) => {');
  const sendStart = source.indexOf('const sendTest = async () => {');
  const sendEnd = source.indexOf('// v0.97: verify', sendStart);
  assert.ok(selectionStart >= 0 && sendStart > selectionStart && sendEnd > sendStart);
  const selection = source.slice(selectionStart, sendStart);
  const send = source.slice(sendStart, sendEnd);

  assert.ok(selection.includes('sendRequestGeneration.current += 1;'));
  assert.ok(selection.includes('selectedUrlRef.current = baseUrl;'));
  assert.ok(selection.includes('setSending(false);'));
  assert.ok(selection.includes('setResult(null);'));

  assert.ok(send.includes('const targetUrl = selectedUrlRef.current;'));
  assert.ok(send.includes('const requestId = ++sendRequestGeneration.current;'));
  assert.ok(send.includes('await window.openBot.sendToTrustedA2aAgent(targetUrl, requestMessage)'));
  assert.ok(send.includes('requestId !== sendRequestGeneration.current'));
  assert.ok(send.includes('selectedUrlRef.current !== targetUrl'));
  assert.ok(send.includes('if (mountedRef.current && requestId === sendRequestGeneration.current)'));

  const cleanupStart = source.indexOf('return () => {');
  const cleanupEnd = source.indexOf('};', cleanupStart);
  const cleanup = source.slice(cleanupStart, cleanupEnd);
  assert.ok(cleanup.includes('sendRequestGeneration.current += 1;'));
  assert.ok(cleanup.includes('sendInFlight.current = false;'));
});
