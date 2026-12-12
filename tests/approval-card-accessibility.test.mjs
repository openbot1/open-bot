import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ApprovalCard.tsx', import.meta.url),
  'utf8',
);

test('approval alert is named by its localized heading', () => {
  assert.ok(source.includes("import { useId, useState } from 'react'"));
  assert.ok(source.includes('const headingId = useId()'));
  assert.ok(source.includes('role="alert" aria-labelledby={headingId} aria-describedby={descriptionIds}'));
  assert.ok(source.includes('const requestLineId = useId()'));
  assert.ok(source.includes('const argsSummaryId = useId()'));
  assert.ok(source.includes('id={requestLineId}'));
  assert.ok(source.includes('id={argsSummaryId}'));
  assert.ok(source.includes('approval.reason ? reasonId : null'));
  assert.ok(source.includes('approval.risk ? riskId : null'));
  assert.ok(source.includes("<h3 id={headingId}>{t('approval.title')}</h3>"));
});

test('edited argument disclosure and JSON textarea expose accessible state and context', () => {
  assert.ok(source.includes('aria-expanded={showEdit}'));
  assert.ok(source.includes('const editArgsHintId = useId()'));
  assert.ok(source.includes('const jsonErrorId = useId()'));
  assert.ok(source.includes('id={editArgsHintId}'));
  assert.ok(source.includes("aria-label={t('approval.argsLabel')}"));
  assert.ok(source.includes('aria-describedby={jsonError ? `${editArgsHintId} ${jsonErrorId}` : editArgsHintId}'));
  assert.ok(source.includes('aria-invalid={Boolean(jsonError)}'));
  assert.ok(source.includes('<p id={jsonErrorId}'));
});

test('approval decisions and edited JSON submission remain unchanged', () => {
  assert.ok(source.includes('onRespond(approval.callId, true)'));
  assert.ok(source.includes('onRespond(approval.callId, true, undefined, true)'));
  assert.ok(source.includes('onRespond(approval.callId, false)'));
  assert.ok(source.includes('onRespond(approval.callId, true, restoreRedactedApprovalArgs(parsed, callArgs) as Record<string, unknown>)'));
  assert.ok(source.includes("throw new Error('args must be a JSON object')"));
});
