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

test('template mutation completions cannot update state or call parent callbacks after unmount', () => {
  const actions = [
    ['saveTemplate', 'const applyTemplate'],
    ['applyTemplate', 'const exportTemplate'],
    ['exportTemplate', 'const importTemplateFile'],
    ['importTemplateFile', 'const deleteTemplate'],
    ['doDeleteTemplate', 'return ('],
  ];
  for (const [name, end] of actions) {
    const start = source.indexOf(`const ${name} = async`);
    assert.ok(start >= 0, name + ' handler exists');
    const body = source.slice(start, source.indexOf(end, start));
    assert.ok(body.includes('const isCurrent = beginAction('), name + ' owns an action generation');
    assert.ok(body.includes('if (isCurrent()) setError('), name + ' guards errors');
    assert.ok(body.includes('if (isCurrent()) setBusy(false);'), name + ' guards busy cleanup');
  }
  assert.ok(source.includes('if (!isCurrent()) return;'));
  const applyStart = source.indexOf('const applyTemplate = async');
  const applyEnd = source.indexOf('const exportTemplate', applyStart);
  const applyBody = source.slice(applyStart, applyEnd);
  assert.ok(applyBody.indexOf('if (!isCurrent()) return;') < applyBody.indexOf('onInstalled();'));
  assert.ok(source.includes('if (!mountedRef.current) return () => false;'));
  assert.match(source, /mountedRef\.current = false;[\s\S]*?templatesLoadGenerationRef\.current \+= 1;[\s\S]*?for \(const key of Object\.keys\(actionGenerationRef\.current\)\)/);
});

test('template import file reading and DOM export are abandoned after modal unmount', () => {
  const importStart = source.indexOf('const importTemplateFile = async');
  const importEnd = source.indexOf('const deleteTemplate', importStart);
  const importBody = source.slice(importStart, importEnd);
  assert.ok(importBody.indexOf('await file.text()') < importBody.indexOf('if (!isCurrent()) return;'));
  assert.ok(importBody.includes('if (isCurrent()) {\n        setBusy(false);'));
  const exportStart = source.indexOf('const exportTemplate = async');
  const exportEnd = source.indexOf('const importTemplateFile', exportStart);
  const exportBody = source.slice(exportStart, exportEnd);
  assert.ok(exportBody.indexOf('await window.openBot.exportPluginTemplate') < exportBody.indexOf('if (!isCurrent()) return;'));
  assert.ok(exportBody.includes('if (!isCurrent()) return;'));
});

test('template list reads are invalidated when the modal unmounts', () => {
  assert.ok(source.includes('const mountedRef = useRef(false);'));
  assert.match(source, /mountedRef\.current = true;\s*void loadTemplates\(\);\s*return \(\) => \{\s*mountedRef\.current = false;\s*templatesLoadGenerationRef\.current \+= 1;/);
});
