import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/TemplatePluginModal.tsx', import.meta.url),
  'utf8',
);

test('template list refreshes are last-request-wins and ignore stale completions', () => {
  assert.ok(source.includes('const templatesLoadGenerationRef = useRef(0);'));
  assert.ok(source.includes('const requestId = ++templatesLoadGenerationRef.current;'));
  assert.ok(source.includes('const isCurrent = () => mountedRef.current && templatesLoadGenerationRef.current === requestId;'));
  assert.ok(source.includes('if (!isCurrent()) return;'));
  assert.ok(source.includes('if (isCurrent()) setLoadError(redactTemplatePluginErrorMessage(e, t(\'pluginTemplate.loadError\')));'));
  assert.ok(source.includes('if (showLoading && isCurrent()) setTemplatesLoading(false);'));
});

test('template list reads are invalidated when the modal unmounts', () => {
  assert.ok(source.includes('const mountedRef = useRef(false);'));
  assert.match(source, /mountedRef\.current = true;\s*void loadTemplates\(\);\s*return \(\) => \{\s*mountedRef\.current = false;\s*templatesLoadGenerationRef\.current \+= 1;/);
});
