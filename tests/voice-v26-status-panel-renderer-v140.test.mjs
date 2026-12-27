import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveVoiceStatusPanelData } from '../apps/desktop/src/renderer/components/voiceStatusPanelV26Model.ts';

function snapshot(sessionId, state = 'listening') {
  return { sessionId, state, providerName: sessionId, latencyMs: 100, budgetMs: 4000 };
}

function resource(uri, value) {
  return { uri, snapshot: value };
}

test('Voice v26 panel follows each new host snapshot instead of retaining the first one', () => {
  const first = resolveVoiceStatusPanelData(snapshot('session-a'), null, snapshot('demo'));
  const nextSnapshot = snapshot('session-b', 'speaking');
  const next = resolveVoiceStatusPanelData(nextSnapshot, null, snapshot('demo'));

  assert.equal(first.snapshot.sessionId, 'session-a');
  assert.equal(next.snapshot, nextSnapshot);
  assert.equal(next.snapshot.sessionId, 'session-b');
  assert.equal(next.snapshot.state, 'speaking');
  assert.equal(next.isDemo, false);
});

test('Voice v26 panel follows the latest ui:// resource and its snapshot', () => {
  const first = resource('ui://voice-v26/status?session=a', snapshot('a'));
  const next = resource('ui://voice-v26/status?session=b', snapshot('b', 'thinking'));
  const firstView = resolveVoiceStatusPanelData(null, first, snapshot('demo'));
  const nextView = resolveVoiceStatusPanelData(null, next, snapshot('demo'));

  assert.equal(firstView.resource.uri, first.uri);
  assert.equal(nextView.resource, next);
  assert.equal(nextView.snapshot, next.snapshot);
  assert.equal(nextView.snapshot.sessionId, 'b');
  assert.equal(nextView.isDemo, false);
});

test('explicit snapshot takes precedence over resource snapshot; demo is only a fallback', () => {
  const explicit = snapshot('explicit', 'interrupted');
  const suppliedResource = resource('ui://voice-v26/status?session=resource', snapshot('resource'));
  const selected = resolveVoiceStatusPanelData(explicit, suppliedResource, snapshot('demo'));
  const fallback = resolveVoiceStatusPanelData(null, null, snapshot('demo'));

  assert.equal(selected.snapshot, explicit);
  assert.equal(selected.resource, suppliedResource);
  assert.equal(selected.isDemo, false);
  assert.equal(fallback.snapshot.sessionId, 'demo');
  assert.equal(fallback.isDemo, true);
});
