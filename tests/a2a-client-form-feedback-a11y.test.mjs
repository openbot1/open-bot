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

test('A2A client announces asynchronous errors and success without changing request behavior', () => {
  assert.ok(source.includes('role="alert" aria-live="assertive" aria-atomic="true">{error}'));
  assert.ok(source.includes('role="status" aria-live="polite" aria-atomic="true">{notice}'));
  assert.ok(source.includes('redactToolEventValue(e instanceof Error ? e.message : t(\'a2a.loadError\'))'));
  assert.ok(source.includes('data-testid="a2a-trial-message"'));
  assert.ok(source.includes("if (e.key === 'Enter') void sendTest();"));
  assert.ok(source.includes('disabled={sending || !message.trim()}'));
  assert.ok(source.includes('window.openBot.sendToTrustedA2aAgent(selectedUrl, message.trim())'));
});
