import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ModelPicker.tsx', import.meta.url),
  'utf8',
);

test('Model Picker search indexes safe local engine and account runtime metadata', () => {
  const searchable = source.match(
    /const searchable = normalizeSearchText\(\[([\s\S]*?)\]\.join\(' '\)\);/,
  )?.[1] ?? '';

  assert.ok(searchable.length > 0, 'provider search index must be present');
  for (const field of [
    "entry.accountMethod ?? ''",
    "entry.detectedKind ?? ''",
    "entry.version ?? ''",
    "entry.minVersion ?? ''",
  ]) {
    assert.ok(searchable.includes(field), `search index must include ${field}`);
  }
  assert.match(source, /searchTokens\.every\(\(token\) => searchable\.includes\(token\)\)/);
});

test('runtime metadata is searchable without rendering raw executable/version details in the provider row', () => {
  const providerButton = source.match(
    /className="rail-pick"[\s\S]*?<\/button>/,
  )?.[0] ?? '';

  assert.ok(providerButton.length > 0, 'provider selection control must be present');
  assert.match(providerButton, /entry\.label/);
  assert.doesNotMatch(providerButton, /entry\.(?:accountMethod|detectedKind|version|minVersion)/);
});
