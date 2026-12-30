import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/InterruptCard.tsx', import.meta.url),
  'utf8',
);

test('interrupt alert is named and describes the request plus optional question', () => {
  assert.ok(source.includes("import { useId, useState } from 'react'"));
  assert.ok(source.includes('const headingId = useId()'));
  assert.ok(source.includes('const requestLineId = useId()'));
  assert.ok(source.includes('const questionId = useId()'));
  assert.ok(source.includes('role="alert" aria-labelledby={headingId} aria-describedby={descriptionIds}'));
  assert.ok(source.includes('const descriptionIds = request.question ?'));
  assert.ok(source.includes('`${requestLineId} ${questionId}` : requestLineId'));
  assert.ok(source.includes('<h3 id={headingId}>'));
  assert.ok(source.includes('<p id={requestLineId}'));
  assert.ok(source.includes('<p id={questionId}'));
});

test('reply toggle exposes state and controls a persistent hidden region', () => {
  assert.ok(source.includes('aria-expanded={showReply}'));
  assert.ok(source.includes('aria-controls={replyRegionId}'));
  assert.ok(source.includes('<div id={replyRegionId} hidden={!showReply}'));
  assert.ok(!source.includes('{showReply && ('));
});

test('reply field is named and describes the current pause context', () => {
  assert.ok(source.includes("aria-label={t('interrupt.replyPlaceholder')}"));
  assert.ok(source.includes('aria-describedby={request.question ? questionId : requestLineId}'));
});

test('interrupt response actions retain their existing decisions and message payload', () => {
  assert.ok(source.includes("{ action: 'continue' }"));
  assert.ok(source.includes("{ action: 'deny-tool' }"));
  assert.ok(source.includes("{ action: 'cancel' }"));
  assert.ok(source.includes("{ action: 'continue-with-message', message: answer.trim() }"));
});
