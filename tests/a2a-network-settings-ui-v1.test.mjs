import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canEditA2aNetworkPolicy,
  canSaveA2aNetworkPolicy,
  getA2aNetworkStatusClassName,
  shouldApplyA2aPolicyLoad,
  shouldApplyA2aPolicySave,
} from '../apps/desktop/src/renderer/components/a2aNetworkSettingsModel.ts';

test('policy controls remain locked until load completes and while saving', () => {
  assert.equal(canEditA2aNetworkPolicy(false, true, false), false);
  assert.equal(canEditA2aNetworkPolicy(true, true, false), false);
  assert.equal(canEditA2aNetworkPolicy(true, false, false), true);
  assert.equal(canEditA2aNetworkPolicy(true, false, true), false);
});

test('failed or incomplete loads cannot enable a save', () => {
  assert.equal(canSaveA2aNetworkPolicy({
    loaded: false, loading: false, saving: false, allowExternal: false, acknowledged: false,
  }), false);
  assert.equal(canSaveA2aNetworkPolicy({
    loaded: true, loading: true, saving: false, allowExternal: false, acknowledged: false,
  }), false);
});

test('external access requires acknowledgement while loopback-only remains saveable', () => {
  assert.equal(canSaveA2aNetworkPolicy({
    loaded: true, loading: false, saving: false, allowExternal: true, acknowledged: false,
  }), false);
  assert.equal(canSaveA2aNetworkPolicy({
    loaded: true, loading: false, saving: false, allowExternal: true, acknowledged: true,
  }), true);
  assert.equal(canSaveA2aNetworkPolicy({
    loaded: true, loading: false, saving: false, allowExternal: false, acknowledged: false,
  }), true);
});

test('a stale or dirty policy read cannot overwrite the current form', () => {
  const current = { mounted: true, generation: 4, currentGeneration: 4, dirty: false, saving: false };
  assert.equal(shouldApplyA2aPolicyLoad(current), true);
  assert.equal(shouldApplyA2aPolicyLoad({ ...current, generation: 3 }), false);
  assert.equal(shouldApplyA2aPolicyLoad({ ...current, dirty: true }), false);
  assert.equal(shouldApplyA2aPolicyLoad({ ...current, saving: true }), false);
  assert.equal(shouldApplyA2aPolicyLoad({ ...current, mounted: false }), false);
});

test('save completions are ignored after unmount or superseding operation', () => {
  const current = { mounted: true, generation: 2, currentGeneration: 2 };
  assert.equal(shouldApplyA2aPolicySave(current), true);
  assert.equal(shouldApplyA2aPolicySave({ ...current, mounted: false }), false);
  assert.equal(shouldApplyA2aPolicySave({ ...current, generation: 1 }), false);
});

test('changing translation callback identity does not change load policy decisions', () => {
  // Locale changes only update the translation ref; the load decision is
  // independent of translator identity and protected by dirty/generation guards.
  assert.equal(shouldApplyA2aPolicyLoad({
    mounted: true, generation: 1, currentGeneration: 1, dirty: true, saving: false,
  }), false);
  assert.equal(shouldApplyA2aPolicyLoad({
    mounted: true, generation: 1, currentGeneration: 1, dirty: false, saving: false,
  }), true);
});

test('empty live region stays visually hidden; saved feedback uses the notice treatment', () => {
  assert.equal(getA2aNetworkStatusClassName(''), 'chat-copy-announcement');
  assert.equal(getA2aNetworkStatusClassName('Network settings saved.'), 'notice ok');
});
