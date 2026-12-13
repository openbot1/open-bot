import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/TemplatePluginModal.tsx', import.meta.url),
  'utf8',
);

test('Template Plugin load and mutation errors are redacted before display', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  assert.ok(source.includes("setLoadError(String(redactToolEventValue(e instanceof Error ? e.message : t('pluginTemplate.loadError'))));"));
  assert.equal(source.split("String(redactToolEventValue(e instanceof Error ? e.message : t('pluginTemplate.loadError')))").length - 1, 6);
  assert.ok(!source.includes("setLoadError(e instanceof Error ? e.message : t('pluginTemplate.loadError'))"));
  assert.ok(!source.includes("message: e instanceof Error ? e.message : t('pluginTemplate.loadError')"));
  assert.ok(source.includes("message: String(redactToolEventValue(e instanceof Error ? e.message : t('pluginTemplate.loadError')))"));
});
