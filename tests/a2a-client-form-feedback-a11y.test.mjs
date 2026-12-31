import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/A2aClientView.tsx', import.meta.url),
  'utf8',
);

test('A2A client form labels are explicitly associated with all three inputs', () => {
  assert.ok(source.includes("import { useEffect, useId, useRef, useState } from 'react'"));
  assert.ok(source.includes('const formId = useId();'));
  assert.ok(source.includes('const urlInputId = `${formId}-url`;'));
  assert.ok(source.includes('const tokenInputId = `${formId}-token`;'));
  assert.ok(source.includes('const trialMessageInputId = `${formId}-trial-message`;'));
  assert.ok(source.includes('<label htmlFor={urlInputId}'));
  assert.ok(source.includes('id={urlInputId}'));
  assert.ok(source.includes('<label htmlFor={tokenInputId}'));
  assert.ok(source.includes('id={tokenInputId}'));
  assert.ok(source.includes('<label htmlFor={trialMessageInputId}'));
  assert.ok(source.includes('id={trialMessageInputId}'));
});

test('A2A client keeps alert and status live regions mounted even while empty', () => {
  assert.ok(source.includes('const EMPTY_LIVE_REGION_STYLE = {'));
  assert.ok(source.includes("clip: 'rect(0, 0, 0, 0)'"));
  assert.ok(source.includes('style={error ? undefined : EMPTY_LIVE_REGION_STYLE}'));
  assert.ok(source.includes('style={notice ? undefined : EMPTY_LIVE_REGION_STYLE}'));

  const alertStart = source.indexOf("className={error ? 'error' : undefined}");
  const alertEnd = source.indexOf('</p>', alertStart);
  assert.ok(alertStart >= 0 && alertEnd > alertStart, 'persistent alert live region exists');
  const alertRegion = source.slice(alertStart, alertEnd);
  assert.ok(alertRegion.includes('role="alert"'));
  assert.ok(alertRegion.includes('aria-live="assertive"'));
  assert.ok(alertRegion.includes('{error}'));
  assert.ok(!source.slice(Math.max(0, alertStart - 80), alertStart).includes('{error && ('));

  const statusStart = source.indexOf("className={notice ? 'notice ok' : undefined}");
  const statusEnd = source.indexOf('</p>', statusStart);
  assert.ok(statusStart >= 0 && statusEnd > statusStart, 'persistent status live region exists');
  const statusRegion = source.slice(statusStart, statusEnd);
  assert.ok(statusRegion.includes('role="status"'));
  assert.ok(statusRegion.includes('aria-live="polite"'));
  assert.ok(statusRegion.includes('{notice}'));
  assert.ok(!source.slice(Math.max(0, statusStart - 80), statusStart).includes('{notice &&'));
});

test('A2A client preserves retry, redaction and trial request behavior', () => {
  assert.ok(source.includes('data-testid="a2a-retry"'));
  assert.ok(source.includes("redactToolEventValue(e instanceof Error ? e.message : t('a2a.loadError'))"));
  assert.ok(source.includes('data-testid="a2a-trial-message"'));
  assert.ok(source.includes("if (e.key === 'Enter') void sendTest();"));
  assert.ok(source.includes('disabled={sending || !message.trim()}'));
  assert.ok(source.includes('window.openBot.sendToTrustedA2aAgent(selectedUrl, message.trim())'));
});
