import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AutomationsView.tsx', import.meta.url),
  'utf8',
);

test('Automation credential mutations share one synchronous single-flight lock', () => {
  assert.match(source, /const credentialActionInFlight = useRef\(false\)/);
  assert.match(source, /const credentialActionGeneration = useRef\(0\)/);
  assert.match(source, /const beginCredentialAction = \(label: string\): number \| null =>/);
  assert.match(source, /if \(!mountedRef\.current \|\| credentialActionInFlight\.current\) return null;/);
  const names = [
    'create','createWebhookKey','rotateWebhookKey','doDeleteWebhookKey',
    'saveSlackSecret','doDeleteSlackSecret','saveComposioSecret','doDeleteComposioSecret',
    'createComposioToken','rotateComposioToken','deleteComposioToken',
  ];
  for (const name of names) {
    const start = source.indexOf(`const ${name} = async`);
    assert.ok(start >= 0, `expected ${name}`);
    const next = source.indexOf('\n  const ', start + 10);
    const handler = source.slice(start, next < 0 ? source.length : next);
    assert.match(handler, /beginCredentialAction\(/);
    assert.match(handler, /finishCredentialAction\(requestId\)/);
    assert.match(handler, /isCurrentCredentialAction\(requestId\)/);
  }
});

test('credential actions ignore late results and errors after unmount or supersession', () => {
  assert.match(source, /const isCurrentCredentialAction = \(requestId: number\): boolean =>/);
  assert.match(source, /credentialActionGeneration\.current \+= 1;\s*credentialActionInFlight\.current = false;/);
  assert.match(source, /if \(isCurrentCredentialAction\(requestId\)\) \{\s*setError/);
});

test('one-time webhook and Composio credentials are only published by their current action', () => {
  assert.match(source, /if \(!isCurrentCredentialAction\(requestId\)\) return;\s*setNewKey\(/);
  assert.match(source, /if \(!isCurrentCredentialAction\(requestId\)\) return;\s*setNewComposioToken\(/);
});

test('all credential buttons and secret inputs respect the shared busy lock', () => {
  assert.doesNotMatch(source, /keyBusy|composioBusy/);
  assert.match(source, /disabled=\{credentialActionBusy !== null\}/);
  assert.match(source, /disabled=\{credentialActionBusy !== null \|\|/);
  assert.equal((source.match(/disabled=\{credentialActionBusy !== null\}/g) || []).length, 10);
  assert.match(source, /disabled=\{creating \|\| credentialActionBusy !== null\}/);
  assert.equal((source.match(/disabled=\{credentialActionBusy !== null \|\|/g) || []).length, 2);
});

test('parent Automations async-load generations remain intact', () => {
  assert.match(source, /automationLoadGeneration\.current/);
  assert.match(source, /runLoadGeneration\.current/);
  assert.match(source, /composioDefsGeneration\.current/);
});

test('creating webhook/Composio automations serializes nested credential setup', () => {
  const start = source.indexOf('const create = async');
  const end = source.indexOf('\n  const toggleEnabled', start);
  const handler = source.slice(start, end);
  assert.match(handler, /const requestId = beginCredentialAction\('automation-create'\)/);
  assert.match(handler, /await window\.openBot\.createAutomationWebhookKey\(created\.id\)/);
  assert.match(handler, /await window\.openBot\.setComposioTriggerSecret\(created\.id, composioSecret\.trim\(\)\)/);
  assert.match(handler, /if \(isCurrentCredentialAction\(requestId\)\) \{\s*setNewKey/);
  assert.match(handler, /if \(mountedRef\.current\) setCreating\(false\)/);
});
