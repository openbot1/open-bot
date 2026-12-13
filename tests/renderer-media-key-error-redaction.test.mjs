import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MediaKeysSection.tsx', import.meta.url),
  'utf8',
);

test('Media key save and clear IPC errors are redacted before entering Settings banners', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.equal(source.split("String(redactToolEventValue(e instanceof Error ? e.message : t('settings.mediaKeys.saveError')))").length - 1, 2);
  assert.ok(!source.includes("setError(e instanceof Error ? e.message : t('settings.mediaKeys.saveError'))"));
  assert.ok(source.includes('role="alert"'));
});
