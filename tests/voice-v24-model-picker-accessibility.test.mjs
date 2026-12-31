import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VoiceV24ModelPicker.tsx', import.meta.url),
  'utf8',
);

test('Voice v24 provider disclosure controls one persistent model-list region', () => {
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes('aria-controls={`voice-v24-provider-models-${provider.id}`}'));
  assert.ok(source.includes('id={`voice-v24-provider-models-${provider.id}`}'));
  assert.ok(source.includes('hidden={!isOpen}'));
  assert.ok(source.includes("style={{ display: isOpen ? 'block' : 'none' }}"));
  assert.doesNotMatch(source, /\{isOpen && \(\s*<ul/);
  assert.ok(source.includes('onClick={() => setExpanded(isOpen ? null : provider.id)}'));
});

test('collapsed provider model lists remain hidden and model selection keeps its existing guards', () => {
  assert.ok(source.includes('provider.models.length === 0'));
  assert.ok(source.includes('const disabled = !usable || model.deprecated === true'));
  assert.ok(source.includes('disabled={disabled || switching}'));
  assert.ok(source.includes('handleSelect({ providerId: provider.id, model: model.id })'));
  assert.ok(source.includes('{model.deprecated === true ? \' (deprecated)\' : \'\'}'));
});
