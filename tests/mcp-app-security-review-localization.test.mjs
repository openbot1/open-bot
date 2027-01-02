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
  const conditionalRunReasonKeys = [
    'mcpApps.review.inferred.runReason.tool',
    'mcpApps.review.inferred.runReason.sample',
    'mcpApps.review.inferred.runReason.manual',
  ];
  for (const key of KEYS.filter((value) => !conditionalRunReasonKeys.includes(value))) {
    assert.ok(SOURCE.includes(`translate('${key}'`), `builder does not translate ${key}`);
  }
  assert.ok(SOURCE.includes('runReason: translate('));
  for (const key of conditionalRunReasonKeys) {
    assert.ok(SOURCE.includes(`'${key}'`), `builder does not select translated run reason ${key}`);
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
  assert.ok(SOURCE.includes("app.origin === 'sample'"));
  assert.ok(SOURCE.includes("app.origin === 'manual'"));
  assert.ok(SOURCE.includes("app.origin === 'tool-result'"));
  assert.ok(SOURCE.includes('emptyPermissionsMessage:'));
  assert.ok(SOURCE.includes("app.origin === 'manual'"));
  assert.ok(SOURCE.includes("review.emptyPermissionsMessage ?? t('mcpApps.review.noPermissions')"));
  assert.ok(SOURCE.includes("runNeedsConfirmation: app.origin === 'tool-result'"));
  assert.ok(SOURCE.includes("'mcpApps.review.inferred.runReason.sample'"));
  assert.ok(SOURCE.includes("'mcpApps.review.inferred.runReason.manual'"));
});
