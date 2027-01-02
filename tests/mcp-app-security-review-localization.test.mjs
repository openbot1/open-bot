import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const SOURCE = read('apps/desktop/src/renderer/components/McpAppSecurityReview.tsx');
const KEYS = [
  "mcpApps.review.inferred.permission.callTool",
  "mcpApps.review.inferred.permission.sampleApp",
  "mcpApps.review.inferred.permission.sampleDetail",
  "mcpApps.review.inferred.warning.unreviewedTool",
  "mcpApps.review.inferred.runReason.tool",
  "mcpApps.review.inferred.runReason.sample",
  "mcpApps.review.inferred.runReason.manual",
  "mcpApps.review.inferred.summary",
  "mcpApps.review.inferred.noPermissions.manual"
];
const LOCALES = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];

test('MCP App Security Review fallback copy exists in every bundled locale', () => {
  for (const locale of LOCALES) {
    const messages = JSON.parse(read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`));
    for (const key of KEYS) {
      assert.equal(typeof messages[key], 'string', `${locale} is missing ${key}`);
      assert.ok(messages[key].trim().length > 0, `${locale} has empty ${key}`);
    }
    const summary = messages['mcpApps.review.inferred.summary'];
    for (const placeholder of ['{title}', '{id}', '{risk}']) {
      assert.ok(summary.includes(placeholder), `${locale} summary is missing ${placeholder}`);
    }
  }
});

test('inferred security review copy is translated instead of hard-coded in the component', () => {
  assert.ok(SOURCE.includes("import { t as translate } from '../i18n';"));
  for (const key of KEYS) {
    assert.ok(SOURCE.includes(`translate('${key}'`), `builder does not translate ${key}`);
  }
  for (const literal of [
    "label: 'Call tool'",
    "label: 'Built-in sample app'",
    "detail: 'Sample open-bot HTML, not fetched from an outside server'",
    'App not reviewed yet — check the permissions below before running it.',
    'Unreviewed app was called as a tool — the user must confirm before running it.',
    'Built-in sample app — runnable.',
  ]) {
    assert.ok(!SOURCE.includes(literal), `hard-coded review copy remains: ${literal}`);
  }
});

test('manual, sample and tool-returned apps receive distinct and accurate review explanations', () => {
  assert.match(SOURCE, /app\\.origin === 'sample'/);
  assert.match(SOURCE, /app\\.origin === 'manual'/);
  assert.match(SOURCE, /app\\.origin === 'tool-result'/);
  assert.ok(SOURCE.includes("emptyPermissionsMessage: app.origin === 'manual'"));
  assert.ok(SOURCE.includes("review.emptyPermissionsMessage ?? t('mcpApps.review.noPermissions')"));
  assert.match(SOURCE, /runNeedsConfirmation: app\\.origin === 'tool-result'/);
  assert.match(SOURCE, /app\\.origin === 'sample'[\\s\\S]*?runReason\\.sample[\\s\\S]*?runReason\\.manual/);
});
