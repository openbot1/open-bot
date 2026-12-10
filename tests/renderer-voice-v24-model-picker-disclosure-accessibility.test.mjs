import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VoiceV24ModelPicker.tsx', import.meta.url),
  'utf8',
);

test('Voice V24 provider disclosures control a named model region', () => {
  const tick = String.fromCharCode(96);
  const interpolation = '$' + '{encodeURIComponent(provider.id)}';
  assert.ok(source.includes('const providerButtonId = ' + tick + 'voice-v24-provider-' + interpolation + tick + ';'));
  assert.ok(source.includes('const modelsPanelId = ' + tick + 'voice-v24-provider-models-' + interpolation + tick + ';'));
  assert.match(source, /id=\{providerButtonId\}/);
  assert.match(source, /aria-expanded=\{isOpen\}/);
  assert.match(source, /aria-controls=\{modelsPanelId\}/);
  assert.match(source, /id=\{modelsPanelId\}/);
  assert.match(source, /role="region"/);
  assert.match(source, /aria-labelledby=\{providerButtonId\}/);
  assert.match(source, /hidden=\{!isOpen\}/);
});

test('Voice V24 model availability and selection behavior remain guarded', () => {
  assert.match(source, /const disabled = !usable \|\| model\.deprecated === true/);
  assert.match(source, /disabled=\{disabled \|\| switching\}/);
  assert.match(source, /handleSelect\(\{ providerId: provider\.id, model: model\.id \}\)/);
  assert.match(source, /if \(selection\.providerId === picker\.current\.providerId && selection\.model === picker\.current\.model\)/);
  assert.match(source, /onClick=\{\(\) => setExpanded\(isOpen \? null : provider\.id\)\}/);
});
