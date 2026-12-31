import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/templatePluginErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const {
  REDACTED_DISPLAY_VALUE,
  redactDisplayValue,
  redactTemplatePluginErrorMessage,
} = await import(helperUrl);

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/TemplatePluginModal.tsx', import.meta.url),
  'utf8',
);

test('all six Template Plugin caught failures are redacted before renderer state', () => {
  assert.ok(source.includes("import { redactTemplatePluginErrorMessage } from './templatePluginErrorRedaction';"));
  assert.equal((source.match(/redactTemplatePluginErrorMessage\\(e, t\\('pluginTemplate\\./g) ?? []).length, 6);
  assert.doesNotMatch(source, /e instanceof Error\\s*\\?\\s*e\\.message/);
  assert.equal((source.match(/role="alert" aria-live="assertive" aria-atomic="true"/g) ?? []).length, 2);
  assert.ok(source.includes('setLoadError(redactTemplatePluginErrorMessage(e, t(\'pluginTemplate.loadError\')));'));
});

test('Template Plugin errors redact provider credentials while preserving ordinary diagnostics', () => {
  const fallback = 'Template operation failed.';
  const secrets = [
    'Template list failed: api_key=INLINE_TEMPLATE_API_KEY',
    'Template install failed: Bearer INLINE_TEMPLATE_BEARER',
    'Template export failed: authorization: Basic INLINE_TEMPLATE_BASIC',
    'Template import failed: https://user:INLINE_TEMPLATE_PASSWORD@example.test/file',
    'Template delete failed ghp_0123456789abcdefghijkl',
  ];
  for (const message of secrets) {
    assert.equal(redactTemplatePluginErrorMessage(new Error(message), fallback), REDACTED_DISPLAY_VALUE, message);
    assert.equal(redactTemplatePluginErrorMessage(message, fallback), REDACTED_DISPLAY_VALUE, message);
  }
  for (const message of ['The template is already installed.', 'Select a template before exporting.']) {
    assert.equal(redactTemplatePluginErrorMessage(new Error(message), fallback), message);
    assert.equal(redactTemplatePluginErrorMessage(message, fallback), message);
  }
});

test('unknown and empty failures use localized fallback without mutating template or IPC data', () => {
  const fallback = 'Không thể tải mẫu plugin.';
  assert.equal(redactTemplatePluginErrorMessage({ message: 'token=INLINE_UNKNOWN' }, fallback), fallback);
  assert.equal(redactTemplatePluginErrorMessage(null, fallback), fallback);
  assert.equal(redactTemplatePluginErrorMessage(new Error(''), fallback), fallback);

  const original = {
    manifest: { name: 'Local plugin', api_key: 'INLINE_SOURCE_TEMPLATE_KEY' },
    config: { entrySource: 'local' },
  };
  const display = redactDisplayValue(original);
  assert.deepEqual(display, {
    manifest: { name: 'Local plugin', api_key: REDACTED_DISPLAY_VALUE },
    config: { entrySource: 'local' },
  });
  assert.equal(original.manifest.api_key, 'INLINE_SOURCE_TEMPLATE_KEY');
  assert.ok(source.includes('window.openBot.applyPluginTemplate({ id: selected.id, overwrite })'));
  assert.ok(source.includes('window.openBot.importPluginTemplate({ json })'));
  assert.ok(source.includes('window.openBot.deletePluginTemplate({ id: template.id })'));
});
